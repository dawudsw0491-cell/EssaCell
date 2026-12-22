alter table public.inventory_unit_audit drop constraint if exists inventory_unit_audit_action_check;
alter table public.inventory_unit_audit add constraint inventory_unit_audit_action_check check(action in ('IDENTIFIER_UPDATED','UNIT_VOIDED','UNIT_MARKED_MISSING'));

create or replace function public.mark_inventory_unit_missing(p_unit_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype; v_source uuid:=gen_random_uuid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_reason,'')))<3 or length(trim(coalesce(p_reason,'')))>500 then raise exception 'Alasan koreksi wajib diisi (3-500 karakter)'; end if;
 select * into v_unit from public.inventory_units where id=p_unit_id for update;
 if not found or v_unit.status<>'AVAILABLE' or not v_unit.is_present then raise exception 'Unit tidak tersedia untuk koreksi'; end if;
 update public.inventory_units set is_present=false where id=p_unit_id;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'STOCK_ADJUSTMENT',-1,1,v_unit.acquisition_cost,'MANUAL_STOCK_CORRECTION',v_source,now(),v_user);
 insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
 values(v_unit.id,'UNIT_MARKED_MISSING',trim(p_reason),jsonb_build_object('status',v_unit.status,'is_present',true),jsonb_build_object('status',v_unit.status,'is_present',false),v_user);
 if v_unit.acquisition_cost>0 then
  v_num:='JRN-'||to_char(timezone('Asia/Jakarta',now())::date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
  values(v_num,(timezone('Asia/Jakarta',now()))::date,'Koreksi persediaan: '||v_unit.identifier,'STOCK_ADJUSTMENT',v_source,v_user) returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'6000',v_unit.acquisition_cost,0,'Kerugian unit tidak ditemukan'),(v_journal,'1100',0,v_unit.acquisition_cost,'Pengurangan nilai persediaan');
  insert into public.accounting_expenses(expense_date,category,description,amount,payment_account,journal_id,created_by)
  values((timezone('Asia/Jakarta',now()))::date,'Selisih Persediaan','Unit tidak ditemukan: '||v_unit.identifier,v_unit.acquisition_cost,'1100',v_journal,v_user);
 end if;
end;$$;

create or replace function public.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype; v_missing integer; v_line record; v_counted integer; v_loss numeric(16,2); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'APPROVED' then raise exception 'Sesi harus disetujui sebelum posting'; end if;
 if exists(select 1 from public.inventory_units iu where iu.status='AVAILABLE' and iu.is_present=true and iu.created_at>v_s.created_at) then raise exception 'Ada unit baru setelah sesi opname dibuat. Batalkan sesi dan buat opname ulang agar snapshot lengkap.'; end if;
 if exists(select 1 from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and (iu.status<>'AVAILABLE' or iu.is_present=false)) then raise exception 'Status atau kehadiran unit berubah setelah snapshot opname. Buat sesi baru.'; end if;
 select count(*) filter(where not is_counted),count(*) filter(where is_counted) into v_missing,v_counted from public.stock_opname_lines where session_id=p_session_id;
 for v_line in select l.*,iu.status,iu.is_present,iu.acquisition_cost from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and not l.is_counted for update of iu loop
  update public.inventory_units set is_present=false where id=v_line.inventory_unit_id and status='AVAILABLE' and is_present=true;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_line.inventory_unit_id,v_line.product_id,v_line.variant_id,'STOCK_ADJUSTMENT',-1,1,v_line.acquisition_cost,'STOCK_OPNAME',p_session_id,now(),v_user);
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(v_line.inventory_unit_id,'UNIT_MARKED_MISSING','Unit tidak ditemukan saat Stock Opname',jsonb_build_object('status',v_line.status,'is_present',true),jsonb_build_object('status',v_line.status,'is_present',false,'opname_session_id',p_session_id),v_user);
 end loop;
 select coalesce(sum(unit_cost),0) into v_loss from public.stock_ledger where source_type='STOCK_OPNAME' and source_id=p_session_id and direction=-1;
 if v_loss>0 then
  v_num:='JRN-'||to_char(v_s.opname_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
  values(v_num,v_s.opname_date,'Selisih persediaan Stock Opname '||v_s.opname_number,'STOCK_OPNAME',p_session_id,v_user) returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'6000',v_loss,0,'Kerugian persediaan hasil opname'),(v_journal,'1100',0,v_loss,'Pengurangan nilai persediaan');
  insert into public.accounting_expenses(expense_date,category,description,amount,payment_account,journal_id,created_by)
  values(v_s.opname_date,'Selisih Persediaan','Selisih unit Stock Opname '||v_s.opname_number,v_loss,'1100',v_journal,v_user);
 end if;
 update public.stock_opname_sessions set status='POSTED',counted_units=v_counted,missing_units=v_missing,posted_by=v_user,posted_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'counted_units',v_counted,'missing_units',v_missing,'inventory_loss',v_loss,'status','POSTED');
end;$$;

create or replace function private.void_inventory_unit(p_unit_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
 perform public.mark_inventory_unit_missing(p_unit_id,p_reason);
 return jsonb_build_object('unit_id',p_unit_id,'status','AVAILABLE','is_present',false);
end;$$;
revoke all on function private.void_inventory_unit(uuid,text) from public,anon,authenticated;
grant execute on function private.void_inventory_unit(uuid,text) to authenticated;
create or replace function public.void_inventory_unit(p_unit_id uuid,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.void_inventory_unit(p_unit_id,p_reason);$$;
revoke all on function public.void_inventory_unit(uuid,text) from public,anon;
grant execute on function public.void_inventory_unit(uuid,text) to authenticated;