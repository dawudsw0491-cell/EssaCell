-- Preserve ledger trace when an AVAILABLE physical unit is reassigned to another SKU.
create or replace function private.log_inventory_unit_variant_reclassification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := gen_random_uuid();
begin
  if old.variant_id is distinct from new.variant_id then
    insert into public.stock_ledger(
      inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,
      unit_cost,source_type,source_id,occurred_at,created_by
    ) values
    (
      old.id,old.product_id,old.variant_id,'STOCK_ADJUSTMENT',-1,1,
      old.acquisition_cost,'UNIT_VARIANT_CORRECTION_OUT',v_event_id,now(),auth.uid()
    ),
    (
      new.id,new.product_id,new.variant_id,'STOCK_ADJUSTMENT',1,1,
      new.acquisition_cost,'UNIT_VARIANT_CORRECTION_IN',v_event_id,now(),auth.uid()
    );
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_unit_variant_reclassification_ledger on public.inventory_units;
create trigger inventory_unit_variant_reclassification_ledger
after update of variant_id on public.inventory_units
for each row
when (old.variant_id is distinct from new.variant_id)
execute function private.log_inventory_unit_variant_reclassification();

revoke all on function private.log_inventory_unit_variant_reclassification() from public,anon,authenticated;
