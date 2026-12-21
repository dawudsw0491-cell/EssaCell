create index if not exists inventory_units_source_receipt_idx on public.inventory_units(source_receipt_id);
create index if not exists product_variants_created_by_idx on public.product_variants(created_by);
create index if not exists products_created_by_idx on public.products(created_by);
create index if not exists stock_ledger_created_by_idx on public.stock_ledger(created_by);
create index if not exists stock_ledger_product_idx on public.stock_ledger(product_id);
create index if not exists stock_receipt_items_product_idx on public.stock_receipt_items(product_id);
create index if not exists stock_receipts_created_by_idx on public.stock_receipts(created_by);
create index if not exists stock_receipts_posted_by_idx on public.stock_receipts(posted_by);
