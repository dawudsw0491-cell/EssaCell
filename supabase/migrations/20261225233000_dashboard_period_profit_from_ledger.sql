create or replace function public.get_sales_daily_summary(
  p_start timestamp with time zone,
  p_end timestamp with time zone
)
returns jsonb
language sql
stable
set search_path = ''
as $function$
with tx as (
  select id,total_amount,total_cost,gross_profit
  from public.sales_transactions
  where p_start is not null and p_end is not null and p_start<p_end
    and created_at>=p_start and created_at<p_end
),
payment as (
  select p.method,sum(p.amount) as amount
  from public.sales_payment_lines p join tx on tx.id=p.transaction_id
  group by p.method
),
units as (
  select count(*)::bigint as total
  from public.sales_transaction_items i join tx on tx.id=i.transaction_id
),
ledger as (
  select
    coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0) revenue,
    coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0) cost,
    coalesce(sum(l.debit-l.credit) filter(where l.account_code='6000'),0) expenses,
    coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0) withdrawals
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where j.status='POSTED'
    and p_start is not null and p_end is not null and p_start<p_end
    and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date
    and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
)
select jsonb_build_object(
  'transaction_count',(select count(*) from tx),
  'unit_count',(select total from units),
  'revenue',ledger.revenue,
  'cost',ledger.cost,
  'profit',ledger.revenue-ledger.cost-ledger.expenses,
  'available_profit',greatest(0,ledger.revenue-ledger.cost-ledger.expenses-ledger.withdrawals),
  'cash',coalesce((select amount from payment where method='CASH'),0),
  'transfer',coalesce((select amount from payment where method='TRANSFER'),0)
)
from ledger;
$function$;