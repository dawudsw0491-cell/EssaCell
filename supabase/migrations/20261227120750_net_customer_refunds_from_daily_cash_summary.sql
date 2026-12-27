-- Applied to Supabase as 20261227120750_net_customer_refunds_from_daily_cash_summary
create or replace function public.get_sales_daily_summary(p_start timestamp with time zone,p_end timestamp with time zone)
returns jsonb language sql stable set search_path to ''
as $function$
with tx as (
 select id,total_amount,total_cost from public.sales_transactions
 where p_start is not null and p_end is not null and p_start<p_end and created_at>=p_start and created_at<p_end
),
payment as (
 select p.method,sum(p.amount) amount from public.sales_payment_lines p join tx on tx.id=p.transaction_id group by p.method
),
units as (
 select count(*)::bigint total from public.sales_transaction_items i join tx on tx.id=i.transaction_id
),
returns as (
 select coalesce(sum(cr.refund_amount),0) revenue,coalesce(sum(sti.unit_cost),0) cost,count(*)::bigint unit_count
 from public.customer_returns cr join public.sales_transaction_items sti on sti.id=cr.sales_transaction_item_id
 where cr.return_date >= (p_start at time zone 'Asia/Jakarta')::date
 and cr.return_date < (p_end at time zone 'Asia/Jakarta')::date
 and p_start is not null and p_end is not null and p_start<p_end
),
refund_payments as (
 select coalesce(sum(cr.refund_amount),0) amount
 from public.customer_returns cr
 where cr.refund_status='REFUNDED' and cr.refunded_at >= p_start and cr.refunded_at < p_end
 and p_start is not null and p_end is not null and p_start<p_end
),
withdrawal as (
 select coalesce(sum(l.debit-l.credit),0) amount from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED' and l.account_code='3200'
 and p_start is not null and p_end is not null and p_start<p_end
 and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date
 and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
),
totals as (select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cost from tx),
net as (
 select totals.revenue-returns.revenue revenue,totals.cost-returns.cost cost,
 returns.unit_count returned_units from totals cross join returns
),
margin as (select revenue-cost amount from net)
select jsonb_build_object(
 'transaction_count',(select count(*) from tx),
 'unit_count',greatest(0,(select total from units)-(select returned_units from net)),
 'revenue',net.revenue,'cost',net.cost,'margin',margin.amount,'profit',margin.amount,
 'available_profit',greatest(0,margin.amount-withdrawal.amount),
 'cash',coalesce((select amount from payment where method='CASH'),0)-(select amount from refund_payments),
 'transfer',coalesce((select amount from payment where method='TRANSFER'),0)
) from net cross join margin cross join withdrawal cross join refund_payments;
$function$;
