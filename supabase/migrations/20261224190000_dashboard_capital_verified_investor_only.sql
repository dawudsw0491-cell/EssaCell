create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path to ''
as $function$
with capital as (
 select
  coalesce((
   select sum(iu.acquisition_cost)
   from public.inventory_units iu
   where iu.status='AVAILABLE' and iu.is_present=true
  ),0)
  + coalesce((
   select sum(r.amount)
   from public.investor_capital_realizations r
   where r.status='VERIFIED'
     and r.realization_type in ('CASH','BANK')
  ),0) amount
),
sales as (
 select coalesce(sum(total_amount),0) revenue,
        coalesce(sum(total_cost),0) cogs
 from public.sales_transactions
),
expenses as (
 select coalesce(sum(amount),0) amount
 from public.accounting_expenses
),
closed as (
 select coalesce(sum(net_profit),0) amount
 from public.accounting_closebooks
),
withdrawn as (
 select coalesce(sum(amount),0) amount
 from public.accounting_profit_withdrawals
)
select jsonb_build_object(
 'capital',capital.amount,
 'revenue',sales.revenue,
 'cogs',sales.cogs,
 'expenses',expenses.amount,
 'operating_profit',sales.revenue-sales.cogs-expenses.amount,
 'closed_profit',closed.amount,
 'withdrawn_profit',withdrawn.amount,
 'available_profit',closed.amount-withdrawn.amount
)
from capital,sales,expenses,closed,withdrawn;
$function$;
