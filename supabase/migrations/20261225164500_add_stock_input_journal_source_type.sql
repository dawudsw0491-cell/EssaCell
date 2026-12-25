alter table public.accounting_journals
  drop constraint accounting_journals_source_type_check;
alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (source_type = any (array[
    'OPENING_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES',
    'STOCK_OPNAME','STOCK_INPUT','CLOSEBOOK','INVESTOR_CAPITAL','CASH_FLOW'
  ]::text[]));
update public.accounting_journals
set source_type = 'STOCK_INPUT'
where status = 'POSTED'
  and source_type = 'STOCK_OPNAME'
  and description = 'Pengakuan stok awal toko'
  and exists (
    select 1 from public.stock_receipts r
    where r.id = accounting_journals.source_id
  );
