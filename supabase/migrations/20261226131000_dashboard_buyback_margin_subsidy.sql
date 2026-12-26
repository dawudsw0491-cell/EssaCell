create or replace function public.get_sales_daily_summary(p_start timestamp with time zone,p_end timestamp with time zone)
returns jsonb language sql stable set search_path to ''
as $function$
with tx as (
 select id,total_amount,total_cost from public.sales_transactions
 where p_start is not null and p_end is not null and p_start<p_end and created_at>=p_start and created_at<p_end
),
payment as (select p.method,sum(p.amount) amount from public.sales_payment_lines p join tx on tx.id=p.transaction_id group by p.method),
units as (select count(*)::bigint total from public.sales_transaction_items i join tx on tx.id=i.transaction_id),
withdrawal as (
 select coalesce(sum(l.debit-l.credit),0) amount from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED' and l.account_code='3200' and p_start is not null and p_end is not null and p_start<p_end
 and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
),
buyback_subsidy as (
 select coalesce(sum(l.debit-l.credit),0) amount from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED' and j.source_type='CUSTOMER_RETURN' and l.account_code='5000'
 and l.memo='Subsidi selisih pembelian kembali dari margin penjualan'
 and p_start is not null and p_end is not null and p_start<p_end
 and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
),
totals as (select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cost from tx),
margin as (select revenue-cost-(select amount from buyback_subsidy) amount from totals)
select jsonb_build_object('transaction_count',(select count(*) from tx),'unit_count',(select total from units),
 'revenue',totals.revenue,'cost',totals.cost,'margin',margin.amount,'profit',margin.amount,
 'available_profit',greatest(0,margin.amount-withdrawal.amount),
 'cash',coalesce((select amount from payment where method='CASH'),0),
 'transfer',coalesce((select amount from payment where method='TRANSFER'),0))
from totals cross join margin cross join withdrawal;
$function$;