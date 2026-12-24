create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path to ''
as $function$
with account_balances as (
  select a.code,a.account_type,
    coalesce(sum(l.debit) filter(where j.status='POSTED'),0) debit,
    coalesce(sum(l.credit) filter(where j.status='POSTED'),0) credit
  from public.accounting_accounts a
  left join public.accounting_journal_lines l on l.account_code=a.code
  left join public.accounting_journals j on j.id=l.journal_id
  group by a.code,a.account_type
),
capital as (
  select coalesce(sum(l.credit-l.debit),0) amount
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where l.account_code='3000' and j.status='POSTED' and j.source_type<>'STOCK_OPNAME'
),
sales as (
  select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs
  from public.sales_transactions
),
live_profit as (
  select coalesce(sum(total_amount-total_cost),0) amount from public.sales_transactions
),
withdrawn as (
  select coalesce(sum(amount),0) amount from public.accounting_profit_withdrawals
)
select jsonb_build_object(
  'capital',capital.amount,
  'total_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET'),0),
  'cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'store_cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'store_bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'owner_cash',coalesce((select debit-credit from account_balances where code='1200'),0),
  'owner_bank',coalesce((select debit-credit from account_balances where code='1210'),0),
  'inventory',coalesce((select debit-credit from account_balances where code='1100'),0),
  'other_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET' and code not in ('1000','1010','1100','1200','1210')),0),
  'revenue',sales.revenue,
  'cogs',sales.cogs,
  'expenses',0,
  'operating_profit',sales.revenue-sales.cogs,
  'closed_profit',live_profit.amount,
  'withdrawn_profit',withdrawn.amount,
  'available_profit',live_profit.amount-withdrawn.amount
)
from capital,sales,live_profit,withdrawn;
$function$;