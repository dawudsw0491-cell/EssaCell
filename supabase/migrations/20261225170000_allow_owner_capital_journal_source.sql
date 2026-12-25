alter table public.accounting_journals
  drop constraint if exists accounting_journals_source_type_check;

alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (
    source_type = any (
      array[
        'OPENING_CAPITAL',
        'OWNER_CAPITAL',
        'OPERATING_EXPENSE',
        'PROFIT_WITHDRAWAL',
        'SALES',
        'STOCK_OPNAME',
        'STOCK_INPUT',
        'CLOSEBOOK',
        'INVESTOR_CAPITAL',
        'CASH_FLOW'
      ]::text[]
    )
  );