alter table public.stock_opname_sessions add column if not exists approved_by uuid references auth.users(id);
alter table public.stock_opname_sessions add column if not exists approved_at timestamptz;
alter table public.stock_opname_sessions drop constraint if exists stock_opname_sessions_status_check;
alter table public.stock_opname_sessions add constraint stock_opname_sessions_status_check check(status in ('DRAFT','APPROVED','POSTED','CANCELLED'));
create index if not exists stock_opname_sessions_approved_by_idx on public.stock_opname_sessions(approved_by);

create or replace function public.approve_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_session public.stock_opname_sessions%rowtype;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_session from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_session.status<>'DRAFT' then raise exception 'Sesi tidak tersedia untuk persetujuan'; end if;
 update public.stock_opname_sessions set status='APPROVED',approved_by=v_user,approved_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'status','APPROVED');
end;$$;
revoke all on function public.approve_stock_opname(uuid) from public,anon;
grant execute on function public.approve_stock_opname(uuid) to authenticated;

create or replace function public.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype; v_missing integer; v_line record; v_counted integer;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'APPROVED' then raise exception 'Sesi harus disetujui sebelum posting'; end if;
 select count(*) filter(where not is_counted),count(*) filter(where is_counted) into v_missing,v_counted from public.stock_opname_lines where session_id=p_session_id;
 for v_line in select l.*,iu.status,iu.is_present,iu.acquisition_cost from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and not l.is_counted for update of iu loop
  if v_line.status<>'AVAILABLE' or not v_line.is_present then raise exception 'Unit % sudah berubah sejak opname dimulai',v_line.identifier; end if;
  update public.inventory_units set is_present=false where id=v_line.inventory_unit_id and status='AVAILABLE' and is_present=true;
  insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
  values(v_line.inventory_unit_id,v_line.product_id,v_line.variant_id,'STOCK_ADJUSTMENT',-1,1,v_line.acquisition_cost,'STOCK_OPNAME',p_session_id,now(),v_user);
  insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
  values(v_line.inventory_unit_id,'UNIT_VOIDED','Unit tidak ditemukan saat Stock Opname',jsonb_build_object('status',v_line.status,'is_present',true),jsonb_build_object('status',v_line.status,'is_present',false,'opname_session_id',p_session_id),v_user);
 end loop;
 update public.stock_opname_sessions set status='POSTED',counted_units=v_counted,missing_units=v_missing,posted_by=v_user,posted_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'counted_units',v_counted,'missing_units',v_missing,'status','POSTED');
end;$$;