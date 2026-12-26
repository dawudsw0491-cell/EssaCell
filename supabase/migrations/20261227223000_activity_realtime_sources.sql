do $$
declare
  target_table text;
  activity_tables text[] := array[
    'accounting_journal_lines',
    'cash_flow_transactions',
    'customer_returns',
    'inventory_unit_purchase_funding',
    'owner_fund_transfers',
    'sales_tradeins',
    'supplier_return_items',
    'supplier_returns'
  ];
begin
  foreach target_table in array activity_tables loop
    if to_regclass('public.' || target_table) is not null
      and not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = target_table
      )
    then
      execute format('alter publication supabase_realtime add table public.%I', target_table);
    end if;
  end loop;
end
$$;
