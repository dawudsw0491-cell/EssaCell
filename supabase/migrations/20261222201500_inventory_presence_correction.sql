create or replace function public.mark_inventory_unit_missing(p_unit_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_unit record; v_source uuid:=gen_random_uuid();
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Alasan koreksi wajib diisi'; end if;
 select * into v_unit from public.inventory_units where id=p_unit_id for update;
 if not found or v_unit.status<>'AVAILABLE' or not v_unit.is_present then raise exception 'Unit tidak tersedia untuk koreksi'; end if;
 update public.inventory_units set is_present=false where id=p_unit_id;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'STOCK_ADJUSTMENT',-1,1,v_unit.acquisition_cost,'MANUAL_STOCK_CORRECTION',v_source,now(),v_user);
 insert into public.inventory_unit_audit(inventory_unit_id,action,reason,changed_by)
 values(v_unit.id,'MARK_NOT_PRESENT',trim(p_reason),v_user);
end;$$;
revoke all on function public.mark_inventory_unit_missing(uuid,text) from public,anon;
grant execute on function public.mark_inventory_unit_missing(uuid,text) to authenticated;
