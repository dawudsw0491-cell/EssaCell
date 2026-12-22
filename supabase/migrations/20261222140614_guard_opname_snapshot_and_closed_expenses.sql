create or replace function public.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype; v_missing integer; v_line record; v_counted integer;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'APPROVED' then raise exception 'Sesi harus disetujui sebelum posting'; end if;
 if exists(select 1 from public.inventory_units iu where iu.status='AVAILABLE' and iu.is_present=true and iu.created_at>v_s.created_at) then
  raise exception 'Ada unit baru setelah sesi opname dibuat. Batalkan sesi dan buat opname ulang agar snapshot lengkap.';
 end if;
 if exists(select 1 from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and (iu.status<>'AVAILABLE' or iu.is_present=false)) then
  raise exception 'Status atau kehadiran unit berubah setelah snapshot opname. Buat sesi baru.';
 end if;
 select count(*) filter(where not is_counted),count(*) filter(where is_counted) into v_missing,v_counted from public.stock_opname_lines where session_id=p_session_id;
 for v_line in select l.*,iu.status,iu.is_present,iu.acquisition_cost from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and not l.is_counted for update of iu loop
  update public.inventory_units set is_present=false where id=v_line.inventory_unit_id and status='AVAILABLE' and is_present=true;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_line.inventory_unit_id,v_line.product_id,v_line.variant_id,'STOCK_ADJUSTMENT',-1,1,v_line.acquisition_cost,'STOCK_OPNAME',p_session_id,now(),v_user);
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(v_line.inventory_unit_id,'UNIT_VOIDED','Unit tidak ditemukan saat Stock Opname',jsonb_build_object('status',v_line.status,'is_present',true),jsonb_build_object('status',v_line.status,'is_present',false,'opname_session_id',p_session_id),v_user);
 end loop;
 update public.stock_opname_sessions set status='POSTED',counted_units=v_counted,missing_units=v_missing,posted_by=v_user,posted_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'counted_units',v_counted,'missing_units',v_missing,'status','POSTED');
end;$$;

create or replace function public.post_operating_expense(p_date date,p_category text,p_description text,p_amount numeric,p_payment_account text default '1000')
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_expense uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_category),'') is null or nullif(trim(p_description),'') is null then raise exception 'Data beban tidak valid'; end if;
 if p_payment_account not in ('1000') then raise exception 'Akun pembayaran belum didukung'; end if;
 if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then raise exception 'Tanggal beban berada pada periode yang sudah di-closebook'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'OPERATING_EXPENSE',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'6000',p_amount,0),(v_journal,p_payment_account,0,p_amount);
 insert into public.accounting_expenses(expense_date,category,description,amount,payment_account,journal_id,created_by) values(p_date,p_category,p_description,p_amount,p_payment_account,v_journal,v_user) returning id into v_expense;
 update public.accounting_journals set source_id=v_expense where id=v_journal;
 return v_expense;
end;$$;