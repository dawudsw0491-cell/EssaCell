drop function if exists public.post_operating_expense(date,text,text,numeric,text);
drop function if exists private.post_operating_expense(date,text,text,numeric,text);

drop table if exists public.accounting_expenses;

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
 v_receipt_value numeric;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data arus kas tidak valid'; end if;
 if p_type not in ('INFLOW','OUTFLOW','TRANSFER') then raise exception 'Jenis transaksi tidak valid'; end if;
 if p_type='INFLOW' and (p_to_account not in ('1000','1010') or p_from_account is not null) then raise exception 'Akun penerimaan tidak valid'; end if;
 if p_type='OUTFLOW' and (p_from_account not in ('1000','1010') or p_to_account is not null or p_receipt_id is null) then
  raise exception 'Pengeluaran ERP hanya dapat dicatat sebagai pembayaran penerimaan stok yang terhubung ke Goods Receipt';
 end if;
 if p_type='TRANSFER' and (p_from_account not in ('1000','1010') or p_to_account not in ('1000','1010') or p_from_account=p_to_account) then raise exception 'Akun transfer tidak valid'; end if;
 if p_type<>'TRANSFER' and length(trim(coalesce(p_evidence_url,'')))<5 then raise exception 'Bukti transaksi wajib diisi'; end if;
 if p_receipt_id is not null then
  if p_type<>'OUTFLOW' then raise exception 'Penerimaan stok hanya dapat ditautkan ke arus kas keluar'; end if;
  select coalesce(sum(unit_cost),0) into v_receipt_value from public.stock_receipt_items where receipt_id=p_receipt_id;
  if v_receipt_value<>p_amount then raise exception 'Nominal pembayaran harus sama dengan total HPP penerimaan: %',v_receipt_value; end if;
 end if;
 v_num:='CF-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 v_jnum:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_jnum,p_date,trim(p_description),'CASH_FLOW',v_user) returning id into v_journal;
 if p_type='INFLOW' then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,p_to_account,p_amount,0),(v_journal,'3000',0,p_amount);
 elsif p_type='OUTFLOW' then
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'1100',p_amount,0),(v_journal,p_from_account,0,p_amount);
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,p_to_account,p_amount,0),(v_journal,p_from_account,0,p_amount);
 end if;
 insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
 values(v_num,p_date,p_type,p_from_account,p_to_account,p_amount,trim(p_description),nullif(trim(coalesce(p_evidence_url,'')),''),p_receipt_id,v_journal,v_user)
 returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 return v_id;
end;
$function$;

delete from public.accounting_accounts where code='6000';
