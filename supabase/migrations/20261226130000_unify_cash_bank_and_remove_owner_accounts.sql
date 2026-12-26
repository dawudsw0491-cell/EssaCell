do $$
declare r record; v_definition text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.prokind='f' and n.nspname in ('public','private')
      and (pg_get_functiondef(p.oid) like '%''1010''%' or pg_get_functiondef(p.oid) like '%''1200''%' or pg_get_functiondef(p.oid) like '%''1210''%')
  loop
    v_definition := pg_get_functiondef(r.oid);
    v_definition := replace(v_definition, '''1010''', '''1000''');
    v_definition := replace(v_definition, '''1200''', '''1000''');
    v_definition := replace(v_definition, '''1210''', '''1000''');
    execute v_definition;
  end loop;
end $$;
update public.accounting_journal_lines set account_code='1000' where account_code in ('1010','1200','1210');
update public.cash_flow_transactions
set from_account=case when from_account in ('1010','1200','1210') then '1000' else from_account end,
    to_account=case when to_account in ('1010','1200','1210') then '1000' else to_account end
where from_account in ('1010','1200','1210') or to_account in ('1010','1200','1210');
update public.stock_receipts
set funding_source=case when funding_source in ('STORE_BANK','OWNER_CASH','OWNER_BANK') then 'STORE_CASH' else funding_source end,
    funding_account_code=case when funding_account_code in ('1010','1200','1210') then '1000' else funding_account_code end
where funding_source in ('STORE_BANK','OWNER_CASH','OWNER_BANK') or funding_account_code in ('1010','1200','1210');
update public.capital_cash_movements set account_code='1000' where account_code in ('1010','1200','1210');
update public.customer_returns set refund_account_code='1000' where refund_account_code in ('1010','1200','1210');
update public.supplier_returns set refund_account_code='1000' where refund_account_code in ('1010','1200','1210');
update public.accounting_accounts set name='Kas/Bank Toko' where code='1000';
delete from public.accounting_accounts where code in ('1010','1200','1210');
