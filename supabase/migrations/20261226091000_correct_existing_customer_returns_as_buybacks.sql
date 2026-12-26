-- Reclassify historical customer-return journals as store buybacks without deleting history.
alter table public.accounting_journals drop constraint accounting_journals_source_type_check;
alter table public.accounting_journals add constraint accounting_journals_source_type_check check(source_type=any(array['OPENING_CAPITAL','OWNER_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES','STOCK_OPNAME','STOCK_INPUT','CLOSEBOOK','INVESTOR_CAPITAL','CASH_FLOW','SUPPLIER_RETURN','SUPPLIER_RETURN_REFUND','CUSTOMER_RETURN','CUSTOMER_RETURN_REFUND','CUSTOMER_RETURN_REVERSAL','CUSTOMER_BUYBACK']));
do $$
declare r record; v_reverse uuid; v_buyback uuid; v_num text; v_day date;
begin
 for r in select cr.id,cr.return_number,cr.refund_amount,cr.refund_status,cr.refund_account_code,cr.return_journal_id,cr.inventory_unit_id,cr.created_by from public.customer_returns cr
 where exists(select 1 from public.accounting_journal_lines l where l.journal_id=cr.return_journal_id and l.account_code in ('4000','5000'))
 loop
  v_day:=(timezone('Asia/Jakarta',now()))::date;
  v_num:='JRN-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by) values(v_num,v_day,'Pembalikan jurnal lama retur pelanggan '||r.return_number,'CUSTOMER_RETURN_REVERSAL',r.id,r.created_by) returning id into v_reverse;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) select v_reverse,account_code,credit,debit,'Pembalikan jurnal retur lama: '||coalesce(memo,'') from public.accounting_journal_lines where journal_id=r.return_journal_id;
  v_num:='JRN-'||to_char(v_day,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by) values(v_num,v_day,'Pembelian kembali unit pelanggan '||r.return_number,'CUSTOMER_BUYBACK',r.id,r.created_by) returning id into v_buyback;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_buyback,'1100',r.refund_amount,0,'Nilai akuisisi baru unit yang dibeli kembali'),(v_buyback,case when r.refund_status='REFUNDED' then coalesce(r.refund_account_code,'1000') else '2100' end,0,r.refund_amount,'Pembayaran atau utang pembelian kembali unit pelanggan');
  update public.customer_returns set return_journal_id=v_buyback,refund_journal_id=case when refund_status='REFUNDED' then v_buyback else null end where id=r.id;
  update public.inventory_units set acquisition_cost=r.refund_amount where id=r.inventory_unit_id;
  update public.stock_ledger set unit_cost=r.refund_amount where source_type='CUSTOMER_RETURN' and source_id=r.id and inventory_unit_id=r.inventory_unit_id;
 end loop;
end $$;