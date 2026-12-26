-- Legacy owner capital and investor commitment entries also use the server date.
create or replace function private.post_owner_capital(p_date date,p_amount numeric,p_account_code text,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text; v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount is null or p_amount<=0 or p_account_code<>'1000' or nullif(trim(p_description),'') is null then raise exception 'Data setoran modal Owner tidak valid'; end if;
 v_num:='JRN-'||to_char(v_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,v_date,p_description,'OWNER_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,p_account_code,p_amount,0,'Setoran modal Owner ke kas/bank toko'),(v_journal,'3000',0,p_amount,'Penambahan modal Owner');
 perform private.settle_unit_purchase_payables(); return v_journal;
end; $function$;

create or replace function public.create_investor_capital_commitment(p_investor_name text,p_amount numeric,p_date date,p_notes text default null)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid; v_user uuid:=auth.uid(); v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_investor_name,''))) not between 2 and 160 or p_amount<=0 then raise exception 'Data komitmen modal tidak valid'; end if;
 insert into public.investor_capital_commitments(investor_name,commitment_amount,commitment_date,notes,created_by)
 values(trim(p_investor_name),p_amount,v_date,nullif(trim(coalesce(p_notes,'')),''),v_user) returning id into v_id;
 return v_id;
end; $function$;

create or replace function public.verify_investor_capital_realization(p_realization_id uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_r public.investor_capital_realizations%rowtype;
 v_amount numeric(16,2);
 v_committed numeric(16,2);
 v_verified numeric(16,2);
 v_account text;
 v_journal uuid;
 v_number text;
 v_funding_count integer:=0;
 v_date date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_r from public.investor_capital_realizations where id=p_realization_id for update;
 if not found or v_r.status<>'PENDING' then raise exception 'Realisasi tidak tersedia untuk verifikasi'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_r.commitment_id::text,0));
 if v_r.realization_type='GOODS' then
  select coalesce(sum(unit_cost),0) into v_amount from public.stock_receipt_items where receipt_id=v_r.receipt_id;
  if v_amount<=0 or not exists(select 1 from public.stock_receipts where id=v_r.receipt_id and investor_realization_id=p_realization_id) then raise exception 'Penerimaan barang belum terhubung atau belum memiliki HPP'; end if;
  if exists(select 1 from public.inventory_unit_purchase_funding where receipt_id=v_r.receipt_id and outstanding_amount>0) then
   update public.inventory_unit_purchase_funding set paid_amount=purchase_cost,outstanding_amount=0,settled_at=now() where receipt_id=v_r.receipt_id and outstanding_amount>0;
   get diagnostics v_funding_count = row_count;
  end if;
 else
  v_amount:=v_r.amount;
  select account_code into v_account from public.capital_cash_movements where realization_id=p_realization_id and evidence_url=v_r.evidence_url;
  if v_account is null then raise exception 'Transaksi kas/bank atau bukti tidak ditemukan'; end if;
 end if;
 select commitment_amount into v_committed from public.investor_capital_commitments where id=v_r.commitment_id and status='ACTIVE' for update;
 if v_committed is null then raise exception 'Komitmen tidak aktif'; end if;
 select coalesce(sum(case when status='VERIFIED' then amount when id=p_realization_id then v_amount else 0 end),0) into v_verified from public.investor_capital_realizations where commitment_id=v_r.commitment_id;
 if v_verified>v_committed then raise exception 'Total realisasi melampaui komitmen'; end if;
 update public.investor_capital_realizations set amount=v_amount,transaction_date=v_date,status='VERIFIED',verified_by=v_user,verified_at=now() where id=p_realization_id;
 update public.capital_cash_movements set transaction_date=v_date where realization_id=p_realization_id;
 v_journal:=gen_random_uuid();
 v_number:='CAP-'||to_char(v_date,'YYYYMMDD')||'-'||upper(substr(replace(v_journal::text,'-',''),1,8));
 insert into public.accounting_journals(id,journal_number,journal_date,description,source_type,source_id,status,created_by)
 values(v_journal,v_number,v_date,case when v_r.realization_type='GOODS' then 'Realisasi modal barang dari Stock Input' else 'Setoran modal kas/bank' end,'INVESTOR_CAPITAL',p_realization_id,'POSTED',v_user);
 if v_r.realization_type='GOODS' then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,'2200',v_amount,0,'Pengalihan utang penerimaan barang menjadi modal disetor'),(v_journal,'3000',0,v_amount,'Realisasi modal dalam bentuk persediaan barang');
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,v_account,v_amount,0,'Modal masuk ke kas/bank'),(v_journal,'3000',0,v_amount,'Modal disetor');
  if v_account='1000' then perform private.settle_unit_purchase_payables(); end if;
 end if;
 return jsonb_build_object('realization_id',p_realization_id,'verified_amount',v_amount,'status','VERIFIED','journal_id',v_journal,'funding_rows_settled',v_funding_count);
end; $function$;
