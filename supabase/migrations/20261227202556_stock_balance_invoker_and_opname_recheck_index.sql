create index if not exists stock_opname_lines_rechecked_by_idx
on public.stock_opname_lines(rechecked_by);

create or replace view public.stock_balance
with (security_invoker=true)
as
select p.id as product_id,p.name as product_name,p.brand,p.category,p.condition,
 v.id as variant_id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type,
 count(*)::integer as available_qty,
 coalesce(sum(u.acquisition_cost),0)::numeric(18,2) as available_value
from public.inventory_units u
join public.products p on p.id=u.product_id
join public.product_variants v on v.id=u.variant_id
where u.status='AVAILABLE' and u.is_present=true
group by p.id,p.name,p.brand,p.category,p.condition,v.id,v.sku,v.network,v.ram,v.rom,v.color,v.warranty_type;
