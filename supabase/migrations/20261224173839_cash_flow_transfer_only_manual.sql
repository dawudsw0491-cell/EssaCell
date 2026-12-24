create or replace function public.post_cash_flow_transaction(
 p_date date,
 p_type text,
 p_amount numeric,
 p_from_account text,
 p_to_account text,
 p_description text,
 p_evidence_url text default null,
 p_receipt_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_id uuid;
 v_journal uuid;
 v_num text;
 v_jnum text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
  raise exception 'Akun tidak aktif';
 end if;
 if p_type<>'TRANSFER' then
  raise exception 'Arus masuk dan keluar dicatat otomatis dari transaksi sumber';
 end if;
 if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null then
  raise exception 'Data transfer tidak valid';
 end if;
 if p_from_account not in ('1000','1010') or p_to_account not in ('1000','1010') or p_from_account=p_to_account then
  raise exception 'Akun transfer tidak valid';
 end if;
 if p_receipt_id is not null then
  raise exception 'Transfer tidak boleh ditautkan ke penerimaan stok';
 end if;
 v_num:='CF-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 v_jnum:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_jnum,p_date,trim(p_description),'CASH_FLOW',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit)
 values(v_journal,p_to_account,p_amount,0),(v_journal,p_from_account,0,p_amount);
 insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
 values(v_num,p_date,'TRANSFER',p_from_account,p_to_account,p_amount,trim(p_description),null,null,v_journal,v_user)
 returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 return v_id;
end;
$function$;
