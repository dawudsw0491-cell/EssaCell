-- Remove the superseded unit-detail RPC overload that allowed identifier edits.
drop function if exists public.edit_inventory_unit_detail(uuid, uuid, text, numeric, text);
drop function if exists private.edit_inventory_unit_detail(uuid, uuid, text, numeric, text);
