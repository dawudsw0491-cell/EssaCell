create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path = ''
as $function$
with capital as (
 select coalesce(sum(amount),0) amount
 from public.investor_capital_realizations
 where status='VERIFIED' and realization_type in ('CASH','BANK')
),
sales as (
 select coalesce(sum(total_amount),0) revenue,
        coalesce(sum(total_cost),0) cogs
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