create or replace function private.create_sales_accounting_journal()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
 v_tx public.sales_transactions%rowtype; v_paid numeric(16,2); v_trade_value numeric(16,2); v_payout numeric(16,2);
 v_payout_account text; v_cash_num text; v_journal uuid; v_num text; v_payment record;
begin
 select * into v_tx from public.sales_transactions where id=new.transaction_id;
 if not found then raise exception 'Transaksi penjualan tidak ditemukan'; end if;
 select coalesce(sum(amount),0) into v_paid from public.sales_payment_lines where transaction_id=new.transaction_id;
 select coalesce(sum(trade_in_value),0) into v_trade_value from public.sales_tradeins where transaction_id=new.transaction_id;
 select max(payout_account) into v_payout_account from public.sales_tradeins where transaction_id=new.transaction_id;
 v_payout:=greatest(v_trade_value-v_tx.total_amount,0);
 if v_paid+least(v_trade_value,v_tx.total_amount)<>v_tx.total_amount then return new; end if;
 if exists(select 1 from public.accounting_journals where source_type='SALES' and source_id=new.transaction_id) then return new; end if;
 v_num:='JRN-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,source_id,created_by)
 values(v_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'Penjualan '||v_tx.transaction_number,'SALES',v_tx.id,v_tx.created_by) returning id into v_journal;
 for v_payment in select method,sum(amount) amount from public.sales_payment_lines where transaction_id=new.transaction_id group by method loop
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'1000',v_payment.amount,0,'Penerimaan metode '||v_payment.method);
 end loop;
 if v_trade_value>0 then insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'1100',v_trade_value,0,'Persediaan masuk dari trade-in'); end if;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'4000',0,v_tx.total_amount,'Pendapatan penjualan');
 if v_tx.total_cost>0 then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'5000',v_tx.total_cost,0,'Harga pokok penjualan'),(v_journal,'1100',0,v_tx.total_cost,'Pengurangan nilai persediaan');
 end if;
 if v_payout>0 then
  if v_payout_account not in ('1000','1000') then raise exception 'Sumber pembayaran selisih trade-in tidak valid'; end if;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,v_payout_account,0,v_payout,'Uang pengambilan unit trade-in');
  v_cash_num:='CF-'||to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
  insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
  values(v_cash_num,(v_tx.created_at at time zone 'Asia/Jakarta')::date,'OUTFLOW',v_payout_account,null,v_payout,'Uang pengambilan unit trade-in · '||v_tx.transaction_number,null,null,v_journal,v_tx.created_by);
 end if;
 perform private.settle_unit_purchase_payables();
 return new;
end;
$function$;

create or replace function private.receive_supplier_return_refund(p_return_id uuid,p_account_code text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_return public.supplier_returns%rowtype; v_journal uuid;
 v_date date:=(timezone('Asia/Jakarta',now()))::date; v_amount numeric(18,2);
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_return from public.supplier_returns where id=p_return_id for update;
 if not found or v_return.refund_status<>'PENDING' then raise exception 'Retur tidak tersedia untuk penerimaan dana'; end if;
 v_amount:=coalesce(v_return.refund_receivable_amount,0);
 if v_amount<=0 then raise exception 'Tidak ada nilai pengembalian dana yang masih menjadi piutang'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal penerimaan dana berada pada periode yang sudah ditutup'; end if;
 if p_account_code<>'1000' then raise exception 'Akun penerimaan pengembalian supplier tidak valid'; end if;
 v_journal:=gen_random_uuid();
 insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
 values(v_journal,'JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),
 v_date,'Penerimaan pengembalian supplier '||v_return.return_number,'SUPPLIER_RETURN_REFUND',v_return.id,'POSTED',v_user);
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1000',v_amount,0,'Dana pengembalian supplier diterima'),(v_journal,'1300',0,v_amount,'Pelunasan piutang pengembalian supplier');
 update public.supplier_returns set refund_status='REFUNDED',refund_account_code='1000',refund_journal_id=v_journal,refunded_at=now(),refund_receivable_amount=0 where id=p_return_id;
 perform private.settle_unit_purchase_payables();
 return jsonb_build_object('return_id',p_return_id,'refund_status','REFUNDED','amount',v_amount,'account_code','1000');
end;
$function$;
