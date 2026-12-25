update public.accounting_journals j
set journal_date = (r.received_at at time zone 'Asia/Jakarta')::date,
    journal_number = 'STK-' || to_char((r.received_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD') || '-' || right(j.journal_number,8)
from public.stock_receipts r
where j.source_type='STOCK_INPUT'
  and j.source_id=r.id
  and j.journal_date <> (r.received_at at time zone 'Asia/Jakarta')::date;
