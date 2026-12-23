-- Give every physical inventory unit its own SKU, independent of the shared Product Variant.
create sequence if not exists public.inventory_unit_sku_seq start 1;

select setval(
  'public.inventory_unit_sku_seq',
  coalesce((
    select max((regexp_match(sku, '^ESC-([0-9]+)$'))[1]::bigint) + 1
    from public.product_variants
    where sku ~ '^ESC-[0-9]+$'
  ), 1),
  false
);

alter table public.inventory_units
  add column if not exists unit_sku text
  not null default ('ESC-' || lpad(nextval('public.inventory_unit_sku_seq')::text, 6, '0'));

create unique index if not exists inventory_units_unit_sku_uidx
  on public.inventory_units(unit_sku);

grant usage, select on sequence public.inventory_unit_sku_seq to authenticated;

comment on column public.inventory_units.unit_sku is
  'Unique SKU for one physical unit; paired with that unit IMEI or serial number.';

create or replace function private.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_unit public.inventory_units%rowtype;
  v_variant public.product_variants%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_profiles
    where user_id = auth.uid() and is_active = true
  ) then
    raise exception 'Akun tidak aktif atau profil pengguna tidak ditemukan';
  end if;

  if p_acquisition_cost is null or p_acquisition_cost < 0 then
    raise exception 'Harga modal harus diisi dan tidak boleh negatif';
  end if;
  if length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'Alasan koreksi wajib diisi (3-500 karakter)';
  end if;

  select * into v_unit
  from public.inventory_units
  where id = p_unit_id
  for update;
  if not found then raise exception 'Unit stok tidak ditemukan'; end if;
  if v_unit.status <> 'AVAILABLE' or v_unit.is_present is not true then
    raise exception 'Hanya unit AVAILABLE yang secara fisik tersedia dapat diedit';
  end if;

  select * into v_variant
  from public.product_variants
  where id = p_variant_id and product_id = v_unit.product_id;
  if not found then raise exception 'Variant tidak sesuai dengan Product unit ini'; end if;

  update public.inventory_units
  set variant_id = v_variant.id,
      acquisition_cost = p_acquisition_cost
  where id = v_unit.id;

  insert into public.inventory_unit_audit(
    inventory_unit_id, action, reason, before_data, after_data, changed_by
  ) values (
    v_unit.id,
    'UNIT_DETAILS_UPDATED',
    v_reason,
    jsonb_build_object(
      'unit_sku', v_unit.unit_sku,
      'product_id', v_unit.product_id,
      'variant_id', v_unit.variant_id,
      'identifier_type', v_unit.identifier_type,
      'identifier', v_unit.identifier,
      'acquisition_cost', v_unit.acquisition_cost,
      'status', v_unit.status,
      'is_present', v_unit.is_present
    ),
    jsonb_build_object(
      'unit_sku', v_unit.unit_sku,
      'product_id', v_unit.product_id,
      'variant_id', v_variant.id,
      'network', v_variant.network,
      'ram', v_variant.ram,
      'rom', v_variant.rom,
      'color', v_variant.color,
      'warranty_type', v_variant.warranty_type,
      'identifier_type', v_unit.identifier_type,
      'identifier', v_unit.identifier,
      'acquisition_cost', p_acquisition_cost,
      'status', v_unit.status,
      'is_present', v_unit.is_present
    ),
    auth.uid()
  );

  return jsonb_build_object(
    'unit_id', v_unit.id,
    'unit_sku', v_unit.unit_sku,
    'variant_id', v_variant.id,
    'acquisition_cost', p_acquisition_cost,
    'updated', true
  );
end;
$function$;

revoke all on function private.edit_inventory_unit_detail(uuid, uuid, numeric, text)
  from public, anon, authenticated, service_role;
grant execute on function private.edit_inventory_unit_detail(uuid, uuid, numeric, text)
  to authenticated, service_role;

create or replace function public.edit_inventory_unit_detail(
  p_unit_id uuid,
  p_variant_id uuid,
  p_acquisition_cost numeric,
  p_reason text
)
returns jsonb
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.edit_inventory_unit_detail(
    p_unit_id, p_variant_id, p_acquisition_cost, p_reason
  );
$wrapper$;

revoke all on function public.edit_inventory_unit_detail(uuid, uuid, numeric, text)
  from public, anon, service_role;
grant execute on function public.edit_inventory_unit_detail(uuid, uuid, numeric, text)
  to authenticated;
