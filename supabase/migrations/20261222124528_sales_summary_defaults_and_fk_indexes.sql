-- Complete Sales reporting defaults and cover Sales foreign keys.
create index if not exists sales_transactions_created_by_idx on public.sales_transactions(created_by);
create index if not exists sales_invoices_created_by_idx on public.sales_invoices(created_by);
create index if not exists sales_transaction_items_product_id_idx on public.sales_transaction_items(product_id);
create index if not exists sales_transaction_items_variant_id_idx on public.sales_transaction_items(variant_id);

create or replace function public.get_sales_daily_summary(p_start timestamptz,p_end timestamptz)
returns jsonb language sql security invoker set search_path = ''
as $$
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
  )
  select jsonb_build_object(
    'transaction_count',(select count(*) from tx),
    'unit_count',(select total from units),
    'revenue',(select coalesce(sum(total_amount),0) from tx),
    'cost',(select coalesce(sum(total_cost),0) from tx),
    'profit',(select coalesce(sum(gross_profit),0) from tx),
    'cash',coalesce((select amount from payment where method='CASH'),0),
    'transfer',coalesce((select amount from payment where method='TRANSFER'),0),
    'paylater',coalesce((select amount from payment where method='PAYLATER'),0)
  );
$$;
revoke all on function public.get_sales_daily_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.get_sales_daily_summary(timestamptz,timestamptz) to authenticated;
