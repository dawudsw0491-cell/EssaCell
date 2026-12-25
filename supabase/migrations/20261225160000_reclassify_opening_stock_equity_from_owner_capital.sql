update public.accounting_journal_lines as line
set account_code = '3900'
from public.accounting_journals as journal
where journal.id = line.journal_id
  and journal.status = 'POSTED'
  and journal.source_type = 'STOCK_OPNAME'
  and journal.description = 'Pengakuan stok awal toko'
  and line.account_code = '3000'
  and exists (
    select 1
    from public.accounting_journal_lines as inventory_line
    where inventory_line.journal_id = journal.id
      and inventory_line.account_code = '1100'
      and inventory_line.debit = line.credit
      and inventory_line.credit = 0
  );
