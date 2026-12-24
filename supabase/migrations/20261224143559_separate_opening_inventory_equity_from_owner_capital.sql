insert into public.accounting_accounts(code,name,account_type,is_system)
values('3900','Ekuitas Saldo Awal Persediaan','EQUITY',true)
on conflict(code) do update set name=excluded.name,account_type=excluded.account_type,is_system=true;

update public.accounting_journal_lines l
set account_code='3900',memo='Ekuitas persediaan awal toko; bukan setoran kas atau bank Owner'
from public.accounting_journals j
where j.id=l.journal_id
  and j.source_type='STOCK_OPNAME'
  and j.description='Pengakuan stok awal toko'
  and l.account_code='3000'
  and exists(
    select 1 from public.accounting_journal_lines inventory_line
    where inventory_line.journal_id=j.id
      and inventory_line.account_code='1100'
      and inventory_line.debit=l.credit
      and inventory_line.debit>0
  );