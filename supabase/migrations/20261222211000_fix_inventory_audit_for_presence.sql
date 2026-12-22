create or replace function public.mark_inventory_unit_missing(p_unit_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype; v_source uuid:=gen_random_uuid();
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_reason,'')))<3 or length(trim(coalesce(p_reason,'')))>500 then raise exception 'Alasan koreksi wajib diisi (3-500 karakter)'; end if;
 select * into v_unit from public.inventory_units where id=p_unit_id for update;
 if not found or v_unit.status<>'AVAILABLE' or not v_unit.is_present then raise exception 'Unit tidak tersedia untuk koreksi'; end if;
 update public.inventory_units set is_present=false where id=p_unit_id;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'STOCK_ADJUSTMENT',-1,1,v_unit.acquisition_cost,'MANUAL_STOCK_CORRECTION',v_source,now(),v_user);
 insert into public.inventory_unit_audit(inventory_unit_id,action,reason,before_data,after_data,changed_by)
 values(v_unit.id,'UNIT_VOIDED',trim(p_reason),jsonb_build_object('status',v_unit.status,'is_present',true),jsonb_build_object('status',v_unit.status,'is_present',false),v_user);
end;$$;

create or replace function public.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype; v_missing integer; v_line record; v_counted integer;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'DRAFT' then raise exception 'Sesi opname tidak tersedia untuk posting'; end if;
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