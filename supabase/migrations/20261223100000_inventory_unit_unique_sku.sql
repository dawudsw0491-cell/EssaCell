-- Give every physical inventory unit its own SKU, independent of the shared Product Variant.
create sequence if not exists public.inventory_unit_sku_seq start 1;

select setval(
  'public.inventory_unit_sku_seq',
  greatest(
    coalesce((select max((regexp_match(sku, '^ESC-([0-9]+)$'))[1]::bigint) from public.product_variants where sku ~ '^ESC-[0-9]+$'), 0),
    coalesce((select max((regexp_match(unit_sku, '^ESC-([0-9]+)$'))[1]::bigint) from public.inventory_units where unit_sku ~ '^ESC-[0-9]+$'), 0)
  ) + 1,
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
