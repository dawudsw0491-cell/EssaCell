alter table public.accounting_journals drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals add constraint accounting_journals_source_type_check check(source_type in ('OPENING_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES','STOCK_OPNAME','CLOSEBOOK','INVESTOR_CAPITAL','CASH_FLOW'));
create table if not exists public.cash_flow_transactions(
 id uuid primary key default gen_random_uuid(),
 transaction_number text not null unique,
 transaction_date date not null,
 transaction_type text not null check(transaction_type in ('INFLOW','OUTFLOW','TRANSFER')),
 from_account text references public.accounting_accounts(code),
 to_account text references public.accounting_accounts(code),
 amount numeric(16,2) not null check(amount>0),
 description text not null,
 evidence_url text,
 receipt_id uuid unique references public.stock_receipts(id) on delete restrict,
 journal_id uuid unique references public.accounting_journals(id) on delete restrict,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 check((transaction_type='INFLOW' and from_account is null and to_account in ('1000','1010')) or (transaction_type='OUTFLOW' and from_account in ('1000','1010') and to_account is null) or (transaction_type='TRANSFER' and from_account in ('1000','1010') and to_account in ('1000','1010') and from_account<>to_account))
);
alter table public.cash_flow_transactions enable row level security;
drop policy if exists cash_flow_transactions_active_read on public.cash_flow_transactions;
create policy cash_flow_transactions_active_read on public.cash_flow_transactions for select to authenticated using(exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.is_active));
grant select on public.cash_flow_transactions to authenticated;

create or replace function public.post_cash_flow_transaction(p_date date,p_type text,p_amount numeric,p_from_account text,p_to_account text,p_description text,p_evidence_url text default null,p_receipt_id uuid default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_journal uuid; v_num text; v_jnum text; v_receipt_value numeric;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data arus kas tidak valid'; end if;
 if p_type not in ('INFLOW','OUTFLOW','TRANSFER') then raise exception 'Jenis transaksi tidak valid'; end if;
 if p_type='INFLOW' and (p_to_account not in ('1000','1010') or p_from_account is not null) then raise exception 'Akun penerimaan tidak valid'; end if;
 if p_type='OUTFLOW' and (p_from_account not in ('1000','1010') or p_to_account is not null) then raise exception 'Akun pembayaran tidak valid'; end if;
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
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,case when p_receipt_id is not null then '1100' else '6000' end,p_amount,0),(v_journal,p_from_account,0,p_amount);
 else
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,p_to_account,p_amount,0),(v_journal,p_from_account,0,p_amount);
 end if;
 insert into public.cash_flow_transactions(transaction_number,transaction_date,transaction_type,from_account,to_account,amount,description,evidence_url,receipt_id,journal_id,created_by)
 values(v_num,p_date,p_type,p_from_account,p_to_account,p_amount,trim(p_description),nullif(trim(coalesce(p_evidence_url,'')),''),p_receipt_id,v_journal,v_user)
 returning id into v_id;
 update public.accounting_journals set source_id=v_id where id=v_journal;
 return v_id;
end;$$;
revoke all on function public.post_cash_flow_transaction(date,text,numeric,text,text,text,text,uuid) from public,anon;
grant execute on function public.post_cash_flow_transaction(date,text,numeric,text,text,text,text,uuid) to authenticated;