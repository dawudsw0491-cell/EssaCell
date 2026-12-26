-- Force transaction dates to the server event time (Asia/Jakarta).
-- Keep legacy p_date parameters for RPC compatibility, but never trust them.

create or replace function private.post_opening_capital(p_amount numeric, p_date date default (timezone('Asia/Jakarta'::text, now()))::date)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_journal uuid;
 v_num text;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 then raise exception 'Modal harus lebih besar dari nol'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_opening_capital'));
 if exists(select 1 from public.accounting_journals where source_type='OPENING_CAPITAL') then raise exception 'Modal awal sudah pernah dicatat'; end if;
 v_num:='JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_num,v_date,'Pencatatan Modal Awal','OPENING_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit)
 values(v_journal,'1000',p_amount,0),(v_journal,'3000',0,p_amount);
 perform private.settle_unit_purchase_payables();
 return v_journal;
end;
$function$;

create or replace function private.post_profit_withdrawal(p_date date, p_amount numeric, p_description text, p_account_code text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_available_profit numeric(16,2);
 v_cash_balance numeric(16,2);
 v_withdrawal uuid;
 v_journal uuid;
 v_num text;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null or p_account_code not in ('1000','1000') then raise exception 'Data penarikan laba tidak valid'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal penarikan berada pada periode yang sudah ditutup'; end if;
 perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));
 select greatest(0,coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0)-coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0))
 into v_available_profit from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where j.status='POSTED';
 if p_amount>v_available_profit then raise exception 'Penarikan melebihi margin tersedia menurut Buku Besar. Tersedia: %',v_available_profit; end if;
 select coalesce(sum(l.debit-l.credit),0) into v_cash_balance from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code=p_account_code and j.status='POSTED';
 if p_amount>v_cash_balance then raise exception 'Saldo akun % tidak mencukupi. Tersedia: %',p_account_code,greatest(v_cash_balance,0); end if;
 v_num:='JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,v_date,p_description,'PROFIT_WITHDRAWAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'3200',p_amount,0,'Penarikan laba'),(v_journal,p_account_code,0,p_amount,'Penyerahan laba dari kas/bank toko kepada Owner');
 insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by) values(v_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
 update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
 return v_withdrawal;
end;
$function$;

create or replace function public.post_owner_transfer(p_date date, p_amount numeric, p_owner_bank_account_id uuid, p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_balance numeric(16,2);
 v_journal uuid;
 v_transfer uuid;
 v_num text;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or p_owner_bank_account_id is null or nullif(trim(p_description),'') is null then raise exception 'Data setoran Owner tidak valid'; end if;
 if not exists(select 1 from public.owner_bank_accounts where id=p_owner_bank_account_id and is_active) then raise exception 'Rekening Owner tidak ditemukan atau tidak aktif'; end if;
 if exists(select 1 from public.accounting_closebooks where v_date between period_start and period_end) then raise exception 'Tanggal setoran berada pada periode yang sudah ditutup'; end if;
 perform pg_advisory_xact_lock(hashtext('owner_fund_transfer'));
 select coalesce(sum(l.debit-l.credit),0) into v_balance from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code='1000' and j.status='POSTED';
 if p_amount>v_balance then raise exception 'Saldo Kas/Bank Toko tidak mencukupi. Tersedia: %',greatest(v_balance,0); end if;
 v_num:='JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,v_date,trim(p_description),'OWNER_TRANSFER',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'3000',p_amount,0,'Setoran dana ke rekening Owner'),(v_journal,'1000',0,p_amount,'Pengeluaran Kas/Bank Toko untuk Owner');
 insert into public.owner_fund_transfers(transfer_date,amount,owner_bank_account_id,description,journal_id,created_by) values(v_date,p_amount,p_owner_bank_account_id,trim(p_description),v_journal,v_user) returning id into v_transfer;
 update public.accounting_journals set source_id=v_transfer where id=v_journal;
 return v_transfer;
end;
$function$;

create or replace function public.post_cash_flow_transaction(p_date date, p_type text, p_amount numeric, p_from_account text, p_to_account text, p_description text, p_evidence_url text default null, p_receipt_id uuid default null)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_id uuid;
 v_journal uuid;
 v_num text;
 v_jnum text;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_type<>'TRANSFER' then raise exception 'Arus masuk dan keluar dicatat otomatis dari transaksi sumber'; end if;
 if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data transfer tidak valid'; end if;
 if p_from_account not in ('1000','1000') or p_to_account not in ('1000','1000') or p_from_account=p_to_account then raise exception 'Akun transfer tidak valid'; end if;
 if p_receipt_id is not null then raise exception 'Transfer tidak boleh ditautkan ke penerimaan stok'; end if;
 v_num:='CF-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 v_jnum:='JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_jnum,v_date,trim(p_description),'CASH_FLOW',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,p_to_account,p_amount,0),(v_journal,p_from_account,0,p_amount);
 insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
 values(v_num,v_date,'TRANSFER',p_from_account,p_to_account,p_amount,trim(p_description),null,null,v_journal,v_user) returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 return v_id;
end;
$function$;

create or replace function public.create_cash_capital_realization(p_commitment_id uuid, p_type text, p_amount numeric, p_date date, p_evidence_url text, p_notes text default null)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_id uuid;
 v_remaining numeric;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_type not in ('CASH','BANK') or p_amount<=0 or length(trim(coalesce(p_evidence_url,'')))<5 then raise exception 'Realisasi kas/bank tidak valid atau bukti belum diisi'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_commitment_id::text,0));
 select c.commitment_amount-coalesce(sum(case when r.status='VERIFIED' then r.amount else 0 end),0)
 into v_remaining from public.investor_capital_commitments c left join public.investor_capital_realizations r on r.commitment_id=c.id
 where c.id=p_commitment_id and c.status='ACTIVE' group by c.id,c.commitment_amount;
 if v_remaining is null then raise exception 'Komitmen tidak ditemukan atau tidak aktif'; end if;
 if p_amount>v_remaining then raise exception 'Realisasi melebihi sisa komitmen: %',v_remaining; end if;
 insert into public.investor_capital_realizations(commitment_id,realization_type,amount,transaction_date,evidence_url,notes,created_by)
 values(p_commitment_id,p_type,p_amount,v_date,trim(p_evidence_url),nullif(trim(coalesce(p_notes,'')),''),v_user) returning id into v_id;
 insert into public.capital_cash_movements(realization_id,account_code,amount,transaction_date,evidence_url,notes,created_by)
 values(v_id,case when p_type='CASH' then '1000' else '1000' end,p_amount,v_date,trim(p_evidence_url),p_notes,v_user);
 return v_id;
end;
$function$;

create or replace function private.save_stock_input(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_result jsonb;
 v_receipt_id uuid;
 v_total numeric(18,2);
 v_cash numeric(18,2);
 v_paid numeric(18,2);
 v_unpaid numeric(18,2);
 v_journal uuid;
 v_number text;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
 v_row record;
 v_piece numeric(18,2);
 v_remaining numeric(18,2);
 v_payload jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.user_profiles where user_id=auth.uid() and is_active) then raise exception 'Akun tidak aktif'; end if;
 select coalesce(sum((u->>'unit_cost')::numeric),0) into v_total
 from jsonb_array_elements(p_payload->'items') item
 cross join lateral jsonb_array_elements(item->'units') u;
 if v_total<=0 then raise exception 'Total harga modal unit harus lebih besar dari nol'; end if;
 perform pg_advisory_xact_lock(hashtext('unit_purchase_funding'));
 select coalesce(sum(l.debit-l.credit),0) into v_cash
 from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id
 where l.account_code='1000' and j.status='POSTED';
 v_paid:=least(greatest(v_cash,0),v_total);
 v_unpaid:=v_total-v_paid;
 v_payload:=jsonb_set(coalesce(p_payload,'{}'::jsonb),'{received_at}',to_jsonb(now()::text),true);
 v_result:=private.save_stock_input_core(v_payload);
 v_receipt_id:=(v_result->>'receipt_id')::uuid;
 if v_receipt_id is null then raise exception 'Penerimaan unit tidak menghasilkan nomor penerimaan'; end if;
 update public.stock_receipts set funding_source='STORE_CASH',funding_account_code='1000' where id=v_receipt_id;
 v_remaining:=v_paid;
 for v_row in
  select iu.id,ri.unit_cost from public.inventory_units iu
  join public.stock_receipt_items ri on ri.receipt_id=iu.source_receipt_id and ri.identifier_type=iu.identifier_type and ri.identifier=iu.identifier
  where iu.source_receipt_id=v_receipt_id order by iu.created_at,iu.id for update of iu
 loop
  v_piece:=least(v_remaining,v_row.unit_cost);
  insert into public.inventory_unit_purchase_funding(inventory_unit_id,receipt_id,source_type,purchase_cost,paid_amount,outstanding_amount)
  select v_row.id,v_receipt_id,r.source_type,v_row.unit_cost,v_piece,v_row.unit_cost-v_piece from public.stock_receipts r where r.id=v_receipt_id;
  v_remaining:=v_remaining-v_piece;
 end loop;
 v_journal:=gen_random_uuid();
 v_number:='STK-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8));
 insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
 values(v_journal,v_number,v_date,'Pembelian unit melalui Stock Input','STOCK_INPUT',v_receipt_id,'POSTED',auth.uid());
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'1100',v_total,0,'Penambahan persediaan berdasarkan harga modal unit');
 if v_paid>0 then insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'1000',0,v_paid,'Pembayaran pembelian unit dari saldo kas toko'); end if;
 if v_unpaid>0 then insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'2200',0,v_unpaid,'Utang pembelian unit yang belum terbayar'); end if;
 return v_result || jsonb_build_object('accounting_journal',v_number,'accounting_amount',v_total,'paid_amount',v_paid,'outstanding_amount',v_unpaid);
end;
$function$;
