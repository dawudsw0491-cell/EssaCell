create or replace function private.sync_sold_inventory_presence()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if new.status = 'SOLD' then
    new.is_present := false;
  end if;
  return new;
end;
$function$;

drop trigger if exists inventory_units_sync_sold_presence on public.inventory_units;
create trigger inventory_units_sync_sold_presence
before update of status on public.inventory_units
for each row
execute function private.sync_sold_inventory_presence();

update public.inventory_units
set is_present = false
where status = 'SOLD'
  and is_present is distinct from false;
