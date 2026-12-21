create or replace function private.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_identifier text,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u public.inventory_units%rowtype;
  target_variant public.product_variants%rowtype;
  old_variant public.product_variants%rowtype;
  next_identifier text;
  changes jsonb := '{}'::jsonb;
  audit_action text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  next_identifier := upper(trim(p_identifier));
  if next_identifier is null or length(next_identifier) < 3 or length(next_identifier) > 100 then
    raise exception 'IMEI/SN harus berisi 3 sampai 100 karakter';
  end if;
  if p_acquisition_cost is null or p_acquisition_cost < 0 then
    raise exception 'Harga modal tidak boleh kosong atau negatif';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 or length(trim(p_reason)) > 500 then
    raise exception 'Alasan koreksi wajib diisi (3-500 karakter)';
  end if;

  select * into u from public.inventory_units where id = p_unit_id for update;
  if not found then raise exception 'Unit tidak ditemukan'; end if;
  if u.status <> 'AVAILABLE' then raise exception 'Hanya unit AVAILABLE yang dapat dikoreksi'; end if;

  select * into old_variant from public.product_variants where id = u.variant_id;
  if not found then raise exception 'Variant asal tidak ditemukan'; end if;
  select * into target_variant from public.product_variants where id = p_variant_id;
  if not found then raise exception 'Variant tujuan tidak ditemukan'; end if;
  if target_variant.product_id <> u.product_id then
    raise exception 'Variant tujuan harus berasal dari Product yang sama';
  end if;
  if exists(select 1 from public.inventory_units x where upper(x.identifier) = next_identifier and x.id <> p_unit_id) then
    raise exception 'IMEI/SN sudah digunakan unit lain';
  end if;

  if u.variant_id is distinct from target_variant.id then
    changes := changes || jsonb_build_object('variant', jsonb_build_object(
      'before', jsonb_build_object('id', old_variant.id, 'sku', old_variant.sku, 'network', old_variant.network, 'ram', old_variant.ram, 'rom', old_variant.rom, 'color', old_variant.color, 'warranty_type', old_variant.warranty_type),
      'after', jsonb_build_object('id', target_variant.id, 'sku', target_variant.sku, 'network', target_variant.network, 'ram', target_variant.ram, 'rom', target_variant.rom, 'color', target_variant.color, 'warranty_type', target_variant.warranty_type)
    ));
  end if;
  if u.identifier is distinct from next_identifier then
    changes := changes || jsonb_build_object('identifier', jsonb_build_object('before', u.identifier, 'after', next_identifier));
  end if;
  if u.acquisition_cost is distinct from p_acquisition_cost then
    changes := changes || jsonb_build_object('acquisition_cost', jsonb_build_object('before', u.acquisition_cost, 'after', p_acquisition_cost, 'delta', p_acquisition_cost - u.acquisition_cost));
  end if;
  if changes = '{}'::jsonb then raise exception 'Tidak ada perubahan pada data unit'; end if;

  update public.inventory_units
  set variant_id = target_variant.id, identifier = next_identifier, acquisition_cost = p_acquisition_cost
  where id = p_unit_id;

  audit_action := case
    when changes ? 'variant' then 'UNIT_DETAILS_UPDATED'
    when changes ? 'acquisition_cost' then 'COST_UPDATED'
    else 'IDENTIFIER_UPDATED'
  end;

  insert into public.inventory_unit_audit(inventory_unit_id, action, reason, before_data, after_data, changed_by)
  values (
    p_unit_id, audit_action, trim(p_reason),
    jsonb_build_object(
      'product_id', u.product_id, 'product_name', (select name from public.products where id = u.product_id),
      'variant_id', u.variant_id, 'variant_sku', old_variant.sku,
      'variant', jsonb_build_object('sku', old_variant.sku, 'network', old_variant.network, 'ram', old_variant.ram, 'rom', old_variant.rom, 'color', old_variant.color, 'warranty_type', old_variant.warranty_type),
      'identifier_type', u.identifier_type, 'identifier', u.identifier,
      'acquisition_cost', u.acquisition_cost, 'status', u.status
    ),
    jsonb_build_object(
      'product_id', u.product_id, 'product_name', (select name from public.products where id = u.product_id),
      'variant_id', target_variant.id, 'variant_sku', target_variant.sku,
      'variant', jsonb_build_object('sku', target_variant.sku, 'network', target_variant.network, 'ram', target_variant.ram, 'rom', target_variant.rom, 'color', target_variant.color, 'warranty_type', target_variant.warranty_type),
      'identifier_type', u.identifier_type, 'identifier', next_identifier,
      'acquisition_cost', p_acquisition_cost, 'status', u.status, 'changes', changes
    ),
    auth.uid()
  );

  return jsonb_build_object('unit_id', p_unit_id, 'product_id', u.product_id, 'variant_id', target_variant.id, 'identifier', next_identifier, 'acquisition_cost', p_acquisition_cost, 'changes', changes);
end;
$$;

create or replace function public.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_identifier text,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select private.edit_inventory_unit_detail(p_unit_id, p_variant_id, p_identifier, p_acquisition_cost, p_reason); $$;

revoke all on function private.edit_inventory_unit_detail(uuid,uuid,text,numeric,text) from public, anon, authenticated;
grant execute on function private.edit_inventory_unit_detail(uuid,uuid,text,numeric,text) to authenticated;
revoke all on function public.edit_inventory_unit_detail(uuid,uuid,text,numeric,text) from public, anon;
grant execute on function public.edit_inventory_unit_detail(uuid,uuid,text,numeric,text) to authenticated;
