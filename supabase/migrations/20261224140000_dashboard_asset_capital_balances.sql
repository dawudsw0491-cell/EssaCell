create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path=''
as $function$
with account_balances as (
 select a.code,a.account_type,
        coalesce(sum(l.debit) filter (where j.status='POSTED'),0) as debit,
        coalesce(sum(l.credit) filter (where j.status='POSTED'),0) as credit
 from public.accounting_accounts a
 left join public.accounting_journal_lines l on l.account_code=a.code
 left join public.accounting_journals j on j.id=l.journal_id
 group by a.code,a.account_type
),
capital as (
 select coalesce(sum(credit-debit),0) amount from account_balances where code='3000'
),
cash_balance as (
 select coalesce(sum(debit-credit),0) amount from account_balances where code='1000'
),
bank_balance as (
 select coalesce(sum(debit-credit),0) amount from account_balances where code='1010'
),
other_assets as (
 select coalesce(sum(debit-credit),0) amount
 from account_balances where account_type='ASSET' and code not in ('1000','1010','1100')
),
sales as (
 select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs
 from public.sales_transactions
),
live_profit as (
 select coalesce(sum(total_amount-total_cost),0) amount
 from public.sales_transactions
),
withdrawn as (
 select coalesce(sum(amount),0) amount
 from public.accounting_profit_withdrawals
)
select jsonb_build_object(
 'capital',capital.amount,
 'cash',cash_balance.amount,
 'bank',bank_balance.amount,
 'other_assets',other_assets.amount,
 'revenue',sales.revenue,
 'cogs',sales.cogs,
 'expenses',0,
 'operating_profit',sales.revenue-sales.cogs,
 'closed_profit',live_profit.amount,
 'withdrawn_profit',withdrawn.amount,
 'available_profit',live_profit.amount-withdrawn.amount
)
from capital,cash_balance,bank_balance,other_assets,sales,live_profit,withdrawn;
$function$;