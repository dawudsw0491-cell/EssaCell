alter table public.stock_opname_lines
 add column recheck_result text not null default 'NOT_REQUIRED',
 add column rechecked_by uuid references auth.users(id),
 add column rechecked_at timestamptz,
 add constraint stock_opname_lines_recheck_result_check
 check (recheck_result in ('NOT_REQUIRED','PENDING','FOUND','CONFIRMED_MISSING'));

update public.stock_opname_lines l
set recheck_result=case when s.status='POSTED' or l.is_counted then 'NOT_REQUIRED' else 'PENDING' end
from public.stock_opname_sessions s where s.id=l.session_id;

create or replace function private.approve_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_user uuid:=auth.uid(); v_session public.stock_opname_sessions%rowtype;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active=true) then raise exception 'Akun tidak aktif'; end if;
 select * into v_session from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_session.status<>'DRAFT' then raise exception 'Sesi tidak tersedia untuk persetujuan'; end if;
 update public.stock_opname_lines set recheck_result=case when is_counted then 'NOT_REQUIRED' else 'PENDING' end,rechecked_by=null,rechecked_at=null where session_id=p_session_id;
 update public.stock_opname_sessions set status='APPROVED',approved_by=v_user,approved_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'status','APPROVED');
end; $$;

create or replace function private.set_stock_opname_recheck(p_session_id uuid,p_inventory_unit_id uuid,p_result text)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare v_user uuid:=auth.uid(); v_line public.stock_opname_lines%rowtype;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active=true) then raise exception 'Akun tidak aktif'; end if;
 if p_result not in ('FOUND','CONFIRMED_MISSING') then raise exception 'Hasil pemeriksaan ulang tidak valid'; end if;
 perform 1 from public.stock_opname_sessions where id=p_session_id and status='APPROVED' for update;
 if not found then raise exception 'Sesi tidak berada pada tahap pemeriksaan ulang'; end if;
 select * into v_line from public.stock_opname_lines where session_id=p_session_id and inventory_unit_id=p_inventory_unit_id for update;
 if not found or v_line.is_counted then raise exception 'Unit tidak termasuk daftar pemeriksaan ulang'; end if;
 update public.stock_opname_lines set recheck_result=p_result,rechecked_by=v_user,rechecked_at=now() where id=v_line.id;
 return jsonb_build_object('session_id',p_session_id,'inventory_unit_id',p_inventory_unit_id,'recheck_result',p_result);
end; $$;
revoke all on function private.set_stock_opname_recheck(uuid,uuid,text) from public,anon;
grant execute on function private.set_stock_opname_recheck(uuid,uuid,text) to authenticated;

create or replace function public.set_stock_opname_recheck(p_session_id uuid,p_inventory_unit_id uuid,p_result text)
returns jsonb language sql set search_path to ''
as $$ select private.set_stock_opname_recheck($1,$2,$3); $$;
revoke all on function public.set_stock_opname_recheck(uuid,uuid,text) from public,anon;
grant execute on function public.set_stock_opname_recheck(uuid,uuid,text) to authenticated;

create or replace function private.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $$
declare
 v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype;
 v_missing integer:=0; v_counted integer:=0; v_line record;
 v_loss numeric(16,2):=0; v_expected_loss numeric(16,2):=0;
 v_updated integer:=0; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active=true) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'APPROVED' then raise exception 'Sesi harus disetujui sebelum posting'; end if;
 if exists(select 1 from public.stock_opname_lines where session_id=p_session_id and not is_counted and recheck_result='PENDING') then
  raise exception 'Pemeriksaan ulang belum diselesaikan untuk semua unit yang tidak ditemukan pada hitungan pertama';
 end if;
 lock table public.inventory_units in share row exclusive mode;
 if exists(select 1 from public.inventory_units iu where iu.status='AVAILABLE' and iu.is_present=true and iu.created_at>v_s.created_at) then
  raise exception 'Ada unit baru setelah sesi opname dibuat. Batalkan sesi dan buat opname ulang agar snapshot lengkap.';
 end if;
 perform iu.id from public.inventory_units iu join public.stock_opname_lines l on l.inventory_unit_id=iu.id
 where l.session_id=p_session_id order by iu.id for update of iu;
 if exists(select 1 from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id
  where l.session_id=p_session_id and (iu.status<>'AVAILABLE' or iu.is_present=false)) then
  raise exception 'Status atau kehadiran unit berubah setelah snapshot opname. Buat sesi baru.';
 end if;
 select count(*) filter(where recheck_result='CONFIRMED_MISSING'),
        count(*) filter(where is_counted or recheck_result='FOUND'),
        coalesce(sum(iu.acquisition_cost) filter(where l.recheck_result='CONFIRMED_MISSING'),0)
 into v_missing,v_counted,v_expected_loss
 from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id
 where l.session_id=p_session_id;
 for v_line in
  select l.*,iu.status,iu.acquisition_cost from public.stock_opname_lines l
  join public.inventory_units iu on iu.id=l.inventory_unit_id
  where l.session_id=p_session_id and l.recheck_result='CONFIRMED_MISSING'
  order by iu.id for update of iu
 loop
  update public.inventory_units set is_present=false where id=v_line.inventory_unit_id and status='AVAILABLE' and is_present=true;
  get diagnostics v_updated=row_count;
  if v_updated<>1 then raise exception 'Gagal mengonfirmasi unit % sebagai hilang. Posting dibatalkan.',v_line.identifier; end if;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_line.inventory_unit_id,v_line.product_id,v_line.variant_id,'STOCK_ADJUSTMENT',-1,1,v_line.acquisition_cost,'STOCK_OPNAME',p_session_id,now(),v_user);
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(v_line.inventory_unit_id,'UNIT_MARKED_MISSING','Unit dikonfirmasi benar-benar hilang setelah pemeriksaan ulang Stock Opname',
   jsonb_build_object('status',v_line.status,'is_present',true),
   jsonb_build_object('status',v_line.status,'is_present',false,'opname_session_id',p_session_id,'recheck_result','CONFIRMED_MISSING'),v_user);
 end loop;
 select coalesce(sum(unit_cost),0) into v_loss from public.stock_ledger
 where source_type='STOCK_OPNAME' and source_id=p_session_id and direction=-1;
 if v_loss<>v_expected_loss then raise exception 'Nilai koreksi stok tidak cocok dengan HPP unit yang dikonfirmasi hilang. Posting dibatalkan.'; end if;
 if v_loss>0 then
  v_num:='JRN-'||to_char(v_s.opname_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
  values(v_num,v_s.opname_date,'Kerugian persediaan terkonfirmasi setelah pemeriksaan ulang · '||v_s.opname_number,'STOCK_OPNAME',p_session_id,v_user)
  returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'6000',v_loss,0,'Kerugian persediaan unit yang dikonfirmasi hilang'),
        (v_journal,'1100',0,v_loss,'Pengurangan nilai persediaan unit yang dikonfirmasi hilang');
 end if;
 update public.stock_opname_sessions set status='POSTED',counted_units=v_counted,missing_units=v_missing,posted_by=v_user,posted_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'counted_units',v_counted,'missing_units',v_missing,'inventory_loss',v_loss,'status','POSTED');
end; $$;

create or replace view public.stock_balance as
select p.id as product_id,p.name as product_name,p.brand,p.category,p.condition,
 v.id as variant_id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type,
 count(*)::integer as available_qty,
 coalesce(sum(u.acquisition_cost),0)::numeric(18,2) as available_value
from public.inventory_units u
join public.products p on p.id=u.product_id
join public.product_variants v on v.id=u.variant_id
where u.status='AVAILABLE' and u.is_present=true
group by p.id,p.name,p.brand,p.category,p.condition,v.id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type;

comment on function private.post_stock_opname(uuid) is
'Posting Stock Opname hanya mengurangi unit dan nilai persediaan setelah unit yang tidak ditemukan pada hitungan pertama dikonfirmasi hilang oleh pemeriksa manusia pada tahap pemeriksaan ulang.';
