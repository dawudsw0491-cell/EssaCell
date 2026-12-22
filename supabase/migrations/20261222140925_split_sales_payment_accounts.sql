insert into public.accounting_accounts(code,name,account_type) values
 ('1010','Bank','ASSET'),('1020','Penerimaan Paylater','ASSET')
on conflict(code) do update set name=excluded.name,account_type=excluded.account_type;

create or replace function private.create_sales_accounting_journal()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_tx public.sales_transactions%rowtype; v_paid numeric(16,2); v_journal uuid; v_num text; v_payment record;
begin
 select * into v_tx from public.sales_transactions where id=new.transaction_id;
 select coalesce(sum(amount),0) into v_paid from public.sales_payment_lines where transaction_id=new.transaction_id;
 if v_paid<>v_tx.total_amount then return new; end if;
 if exists(select 1 from public.accounting_journals where source_type='SALES' and source_id=new.transaction_id) then return new; end if;
 v_num:='JRN-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'Penjualan '||v_tx.transaction_number,'SALES',v_tx.id,v_tx.created_by)
 returning id into v_journal;
 for v_payment in select method,sum(amount) as amount from public.sales_payment_lines where transaction_id=new.transaction_id group by method loop
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,case v_payment.method when 'TRANSFER' then '1010' when 'PAYLATER' then '1020' else '1000' end,v_payment.amount,0,'Penerimaan metode '||v_payment.method);
 end loop;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'4000',0,v_tx.total_amount,'Pendapatan penjualan');
 if v_tx.total_cost>0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'5000',v_tx.total_cost,0,'Harga pokok penjualan'),
        (v_journal,'1100',0,v_tx.total_cost,'Pengurangan nilai persediaan');
 end if;
 return new;
end;$$;

-- Existing Sales journal entries are balanced and remain as immutable historical snapshots.
