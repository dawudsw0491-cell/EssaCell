-- Use one database clock for all installed devices and repair Stock Input timestamps
create or replace function public.get_system_clock()
returns timestamptz
language sql
volatile
security invoker
set search_path = ''
as $$
  select now();
$$;

revoke all on function public.get_system_clock() from public;
grant execute on function public.get_system_clock() to authenticated;

-- Historical Stock Input rows have reliable server-created timestamps.
-- Reconcile event timestamps and journal dates to the actual save time.
with stock_input_receipts as (
  select r.id, r.created_at
  from public.stock_receipts r
  where exists (
    select 1
    from public.accounting_journals j
    where j.source_type = 'STOCK_INPUT'
      and j.source_id = r.id
  )
)
update public.stock_receipts r
set received_at = s.created_at
from stock_input_receipts s
where r.id = s.id
  and r.received_at is distinct from s.created_at;

with stock_input_receipts as (
  select r.id, r.created_at
  from public.stock_receipts r
  where exists (
    select 1
    from public.accounting_journals j
    where j.source_type = 'STOCK_INPUT'
      and j.source_id = r.id
  )
)
update public.inventory_units iu
set received_at = s.created_at
from stock_input_receipts s
where iu.source_receipt_id = s.id
  and iu.received_at is distinct from s.created_at;

with stock_input_receipts as (
  select r.id, r.created_at
  from public.stock_receipts r
  where exists (
    select 1
    from public.accounting_journals j
    where j.source_type = 'STOCK_INPUT'
      and j.source_id = r.id
  )
)
update public.stock_ledger sl
set occurred_at = s.created_at
from stock_input_receipts s
where sl.source_type = 'STOCK_RECEIPT'
  and sl.source_id = s.id
  and sl.movement_type = 'STOCK_INPUT'
  and sl.occurred_at is distinct from s.created_at;

update public.accounting_journals j
set journal_date = (r.created_at at time zone 'Asia/Jakarta')::date,
    journal_number = regexp_replace(
      j.journal_number,
      '^STK-[0-9]{8}-',
      'STK-' || to_char(r.created_at at time zone 'Asia/Jakarta', 'YYYYMMDD') || '-'
    )
from public.stock_receipts r
where j.source_type = 'STOCK_INPUT'
  and j.source_id = r.id
  and (
    j.journal_date is distinct from (r.created_at at time zone 'Asia/Jakarta')::date
    or j.journal_number !~ ('^STK-' || to_char(r.created_at at time zone 'Asia/Jakarta', 'YYYYMMDD') || '-')
  );
