create unique index if not exists products_identity_unique on public.products(lower(name),lower(brand),condition);
create unique index if not exists stock_receipt_items_identifier_ci_unique on public.stock_receipt_items(upper(identifier));
create unique index if not exists inventory_units_identifier_ci_unique on public.inventory_units(upper(identifier));
create or replace function public.post_stock_receipt(p_receipt_id uuid)
returns jsonb language sql security invoker set search_path='' as $$ select private.post_stock_receipt(p_receipt_id); $$;
revoke all on function public.post_stock_receipt(uuid) from public,anon;
grant execute on function public.post_stock_receipt(uuid) to authenticated;
revoke all on function public.rls_auto_enable() from public,anon,authenticated;
