-- Unify operational cash/bank, constrain profit withdrawals to available margin and store funds,
-- and account customer returns as new unit purchases rather than reversing the original sale.

create or replace function private.post_owner_capital(p_date date,p_amount numeric,p_account_code text,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or p_account_code not in ('1000','1010') or nullif(trim(p_description),'') is null then raise exception 'Data setoran modal Owner tidak valid'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'OWNER_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,p_account_code,p_amount,0,'Setoran modal Owner ke kas/bank toko'),(v_journal,'3000',0,p_amount,'Penambahan modal Owner');
 return v_journal;
end; $function$;

create or replace function private.post_profit_withdrawal(p_date date,p_amount numeric,p_description text,p_account_code text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_available_profit numeric(16,2); v_cash_balance numeric(16,2); v_withdrawal uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null or p_account_code not in ('1000','1010') then raise exception 'Data penarikan laba tidak valid'; end if;
 if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then raise exception 'Tanggal penarikan berada pada periode yang sudah ditutup'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));
 select greatest(0,coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code in ('5000','6000')),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0))
 into v_available_profit from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where j.status='POSTED';
 if p_amount>v_available_profit then raise exception 'Penarikan melebihi margin tersedia menurut Buku Besar. Tersedia: %',v_available_profit; end if;
 select coalesce(sum(l.debit-l.credit),0) into v_cash_balance from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code=p_account_code and j.status='POSTED';
 if p_amount>v_cash_balance then raise exception 'Saldo akun % tidak mencukupi. Tersedia: %',p_account_code,greatest(v_cash_balance,0); end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'PROFIT_WITHDRAWAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'3200',p_amount,0,'Penarikan laba'),(v_journal,p_account_code,0,p_amount,'Penyerahan laba dari kas/bank toko kepada Owner');
 insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by) values(p_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
 update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
 return v_withdrawal;
end; $function$;

create or replace function private.create_customer_return(p_inventory_unit_id uuid,p_customer_name text,p_refund_amount numeric,p_reason text,p_refund_received boolean,p_refund_account_code text default null)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_unit public.inventory_units%rowtype; v_sale_item public.sales_transaction_items%rowtype; v_sale public.sales_transactions%rowtype; v_id uuid; v_number text; v_journal uuid; v_date date:=(timezone('Asia/Jakarta',now()))::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_customer_name,''))) not between 1 and 160 then raise exception 'Nama pelanggan wajib diisi'; end if;
 if p_refund_amount is null or p_refund_amount<=0 then raise exception 'Nilai pembelian kembali wajib lebih besar dari nol'; end if;
 if length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Alasan retur wajib diisi'; end if;
 if p_refund_received and p_refund_account_code not in ('1000','1010') then raise exception 'Pilih kas atau bank toko'; end if;
 if not p_refund_received and p_refund_account_code is not null then raise exception 'Akun pembayaran tidak boleh diisi sebelum dana dibayarkan'; end if;
 perform pg_advisory_xact_lock(hashtext('customer_return_create'));
 select * into v_unit from public.inventory_units where id=p_inventory_unit_id for update;
 if not found or v_unit.status<>'SOLD' or v_unit.is_present then raise exception 'Unit bukan barang terjual yang masih dapat dibeli kembali'; end if;
 select * into v_sale_item from public.sales_transaction_items where inventory_unit_id=p_inventory_unit_id;
 if not found then raise exception 'Transaksi penjualan asal unit tidak ditemukan'; end if;
 select * into v_sale from public.sales_transactions where id=v_sale_item.transaction_id;
 if exists(select 1 from public.customer_returns where inventory_unit_id=p_inventory_unit_id) then raise exception 'Unit ini sudah pernah diretur'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal retur berada pada periode yang sudah ditutup'; end if;
 v_number:='RTC-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values('JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),v_date,'Pembelian kembali unit pelanggan '||v_number,'CUSTOMER_RETURN',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'1100',p_refund_amount,0,'Nilai akuisisi baru unit yang dibeli kembali dari pelanggan'),
 (v_journal,case when p_refund_received then p_refund_account_code else '2100' end,0,p_refund_amount,case when p_refund_received then 'Pembayaran pembelian kembali unit kepada pelanggan' else 'Utang pembayaran pembelian kembali unit kepada pelanggan' end);
 insert into public.customer_returns(return_number,customer_name,inventory_unit_id,sales_transaction_id,sales_transaction_item_id,refund_amount,refund_status,refund_account_code,reason,return_journal_id,refund_journal_id,created_by,refunded_at)
 values(v_number,trim(p_customer_name),v_unit.id,v_sale.id,v_sale_item.id,p_refund_amount,case when p_refund_received then 'REFUNDED' else 'PENDING' end,case when p_refund_received then p_refund_account_code else null end,trim(p_reason),v_journal,case when p_refund_received then v_journal else null end,v_user,case when p_refund_received then now() else null end) returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 update public.inventory_units set status='AVAILABLE',is_present=true,acquisition_cost=p_refund_amount where id=v_unit.id and status='SOLD' and is_present=false;
 if not found then raise exception 'Status unit berubah saat proses pembelian kembali'; end if;
 insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
 values(v_unit.id,v_unit.product_id,v_unit.variant_id,'RETURN',1,1,p_refund_amount,'CUSTOMER_RETURN',v_id,now(),v_user);
 return jsonb_build_object('return_id',v_id,'return_number',v_number,'refund_amount',p_refund_amount,'refund_status',case when p_refund_received then 'REFUNDED' else 'PENDING' end);
end; $function$;

do $$
declare r record; v_journal uuid; v_amount numeric; v_user uuid;
begin
 select created_by into v_user from public.accounting_journals where created_by is not null limit 1;
 if v_user is null then raise exception 'Tidak ditemukan pengguna untuk audit re-klasifikasi saldo'; end if;
 for r in select old_code,new_code from (values ('1200','1000'),('1210','1010')) x(old_code,new_code) loop
  select coalesce(sum(l.debit-l.credit),0) into v_amount from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code=r.old_code and j.status='POSTED';
  if v_amount>0 then
   insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
   values('JRN-'||to_char((timezone('Asia/Jakarta',now()))::date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0'),(timezone('Asia/Jakarta',now()))::date,'Penggabungan saldo kas/bank Owner ke kas/bank toko','CASH_FLOW',v_user) returning id into v_journal;
   insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
   values(v_journal,r.new_code,v_amount,0,'Penggabungan saldo kas/bank operasional'),(v_journal,r.old_code,0,v_amount,'Penutupan akun kas/bank Owner terpisah');
  end if;
 end loop;
end $$;
