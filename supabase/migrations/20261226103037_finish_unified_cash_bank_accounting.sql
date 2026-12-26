do $$
declare v_definition text;
begin
  select pg_get_functiondef('private.save_stock_input(jsonb)'::regprocedure) into v_definition;
  v_definition := replace(v_definition,
    'if v_source not in (''OPENING_STOCK'',''STORE_CASH'',''STORE_BANK'',''OWNER_CASH'',''OWNER_BANK'') then',
    'if v_source not in (''OPENING_STOCK'',''STORE_CASH'') then');
  v_definition := replace(v_definition,
    'if (v_source=''STORE_CASH'' and v_account<>''1000'') or (v_source=''STORE_BANK'' and v_account<>''1000'') or (v_source=''OWNER_CASH'' and v_account<>''1000'') or (v_source=''OWNER_BANK'' and v_account<>''1000'') or (v_source=''OPENING_STOCK'' and v_account is not null) then',
    'if (v_source=''STORE_CASH'' and v_account<>''1000'') or (v_source=''OPENING_STOCK'' and v_account is not null) then');
  v_definition := replace(v_definition,
    'if v_source in (''STORE_CASH'',''STORE_BANK'',''OWNER_CASH'',''OWNER_BANK'') then',
    'if v_source=''STORE_CASH'' then');
  execute v_definition;
end $$;
create or replace function public.get_accounting_summary()
returns jsonb language sql stable set search_path to ''
as $function$
with account_balances as (
 select a.code,a.account_type,coalesce(sum(l.debit) filter(where j.status='POSTED'),0) debit,
        coalesce(sum(l.credit) filter(where j.status='POSTED'),0) credit
 from public.accounting_accounts a left join public.accounting_journal_lines l on l.account_code=a.code
 left join public.accounting_journals j on j.id=l.journal_id group by a.code,a.account_type
), profit as (
 select coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0) amount,
        coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0) withdrawn
 from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where j.status='POSTED'
)
select jsonb_build_object(
 'capital',coalesce((select credit-debit from account_balances where code='3000'),0),
 'total_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET'),0),
 'cash',coalesce((select debit-credit from account_balances where code='1000'),0),'bank',0,
 'store_cash',coalesce((select debit-credit from account_balances where code='1000'),0),'store_bank',0,
 'owner_cash',0,'owner_bank',0,
 'inventory',coalesce((select debit-credit from account_balances where code='1100'),0),
 'other_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET' and code not in ('1000','1100')),0),
 'revenue',coalesce((select credit-debit from account_balances where code='4000'),0),'cogs',coalesce((select debit-credit from account_balances where code='5000'),0),
 'expenses',0,'operating_profit',profit.amount,'closed_profit',profit.amount,'withdrawn_profit',profit.withdrawn,'available_profit',greatest(0,profit.amount-profit.withdrawn)
) from profit;
$function$;
delete from public.accounting_accounts where code='1020' and not exists(select 1 from public.accounting_journal_lines where account_code='1020');
