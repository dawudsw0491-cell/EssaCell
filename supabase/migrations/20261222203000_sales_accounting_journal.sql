-- Journal each completed Sales transaction once, after its full payment split is inserted.
create or replace function private.create_sales_accounting_journal()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_tx public.sales_transactions%rowtype; v_paid numeric(16,2); v_journal uuid; v_num text; v_user uuid:=coalesce(auth.uid(),new.created_at::text::uuid);
begin
 select * into v_tx from public.sales_transactions where id=new.transaction_id;
 select coalesce(sum(amount),0) into v_paid from public.sales_payment_lines where transaction_id=new.transaction_id;
 if v_paid<>v_tx.total_amount then return new; end if;
 if exists(select 1 from public.accounting_journals where source_type='SALES' and source_id=new.transaction_id) then return new; end if;
 v_num:='JRN-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'Penjualan '||v_tx.transaction_number,'SALES',v_tx.id,v_tx.created_by)
 returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1000',v_tx.total_amount,0,'Penerimaan pembayaran penjualan'),
       (v_journal,'4000',0,v_tx.total_amount,'Pendapatan penjualan'),
       (v_journal,'5000',v_tx.total_cost,0,'Harga pokok penjualan'),
       (v_journal,'1100',0,v_tx.total_cost,'Pengurangan nilai persediaan');
 return new;
end;$$;
drop trigger if exists sales_payment_lines_accounting_journal on public.sales_payment_lines;
create trigger sales_payment_lines_accounting_journal after insert on public.sales_payment_lines
for each row execute function private.create_sales_accounting_journal();
