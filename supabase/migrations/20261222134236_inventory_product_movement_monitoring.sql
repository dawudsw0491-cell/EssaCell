-- Inventory product movement monitoring: consecutive-day fast movers and no-sale aging buckets.
create or replace function public.get_inventory_product_monitoring(p_as_of date default (timezone('Asia/Jakarta', now()))::date)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
with available_skus as (
  select
    iu.product_id,
    iu.variant_id,
    p.name as product_name,
    p.brand,
    pv.sku,
    concat_ws(' / ', pv.network, pv.ram, pv.rom, pv.color, pv.warranty_type) as variant_label,
    count(*)::integer as available_units,
    min((iu.received_at at time zone 'Asia/Jakarta')::date) as first_received_date
  from public.inventory_units iu
  join public.products p on p.id = iu.product_id
  join public.product_variants pv on pv.id = iu.variant_id
  where iu.status = 'AVAILABLE'
  group by iu.product_id, iu.variant_id, p.name, p.brand, pv.sku,
    pv.network, pv.ram, pv.rom, pv.color, pv.warranty_type
),
sales_by_sku as (
  select
    i.product_id,
    i.variant_id,
    max((t.created_at at time zone 'Asia/Jakarta')::date) as last_sale_date,
    bool_or((t.created_at at time zone 'Asia/Jakarta')::date = p_as_of) as sold_as_of,
    bool_or((t.created_at at time zone 'Asia/Jakarta')::date = p_as_of - 1) as sold_previous_day
  from public.sales_transaction_items i
  join public.sales_transactions t on t.id = i.transaction_id
  group by i.product_id, i.variant_id
),
classified as (
  select
    a.*,
    s.last_sale_date,
    coalesce(s.last_sale_date, a.first_received_date) as activity_date,
    greatest(0, p_as_of - coalesce(s.last_sale_date, a.first_received_date))::integer as days_without_sale,
    coalesce(s.sold_as_of, false) as sold_as_of,
    coalesce(s.sold_previous_day, false) as sold_previous_day
  from available_skus a
  left join sales_by_sku s on s.product_id = a.product_id and s.variant_id = a.variant_id
)
select jsonb_build_object(
  'as_of', p_as_of,
  'fast_moving', coalesce((
    select jsonb_agg(jsonb_build_object(
      'product_id', product_id, 'variant_id', variant_id, 'product_name', product_name,
      'brand', brand, 'sku', sku, 'variant_label', variant_label,
      'available_units', available_units, 'last_sale_date', last_sale_date
    ) order by available_units desc, product_name)
    from classified where sold_as_of and sold_previous_day
  ), '[]'::jsonb),
  'slow_moving', coalesce((
    select jsonb_agg(jsonb_build_object(
      'product_id', product_id, 'variant_id', variant_id, 'product_name', product_name,
      'brand', brand, 'sku', sku, 'variant_label', variant_label,
      'available_units', available_units, 'days_without_sale', days_without_sale,
      'last_sale_date', last_sale_date, 'first_received_date', first_received_date
    ) order by days_without_sale desc, product_name)
    from classified where days_without_sale between 3 and 4
  ), '[]'::jsonb),
  'unsold_five_days', coalesce((
    select jsonb_agg(jsonb_build_object(
      'product_id', product_id, 'variant_id', variant_id, 'product_name', product_name,
      'brand', brand, 'sku', sku, 'variant_label', variant_label,
      'available_units', available_units, 'days_without_sale', days_without_sale,
      'last_sale_date', last_sale_date, 'first_received_date', first_received_date
    ) order by days_without_sale desc, product_name)
    from classified where days_without_sale >= 5
  ), '[]'::jsonb)
);
$$;

revoke all on function public.get_inventory_product_monitoring(date) from public, anon;
grant execute on function public.get_inventory_product_monitoring(date) to authenticated;
