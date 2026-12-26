
create table if not exists public.owner_bank_accounts (
 id uuid primary key default gen_random_uuid(), bank_name text not null, account_number text not null,
 account_holder text not null, is_active boolean not null default true, created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid(),
 constraint owner_bank_accounts_number_nonempty check(length(trim(account_number))>0),
 constraint owner_bank_accounts_holder_nonempty check(length(trim(account_holder))>0)
);
create unique index if not exists owner_bank_accounts_active_number_uidx on public.owner_bank_accounts(bank_name,account_number) where is_active;
create table if not exists public.owner_fund_transfers (
 id uuid primary key default gen_random_uuid(), transfer_date date not null, amount numeric(16,2) not null check(amount>0),
 owner_bank_account_id uuid not null references public.owner_bank_accounts(id), description text not null,
 journal_id uuid not null references public.accounting_journals(id), created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid()
);
alter table public.owner_bank_accounts enable row level security;
alter table public.owner_fund_transfers enable row level security;
drop policy if exists owner_bank_accounts_authenticated_all on public.owner_bank_accounts;
create policy owner_bank_accounts_authenticated_all on public.owner_bank_accounts for all to authenticated using(true) with check(true);
drop policy if exists owner_fund_transfers_authenticated_select on public.owner_fund_transfers;
create policy owner_fund_transfers_authenticated_select on public.owner_fund_transfers for select to authenticated using(true);
revoke insert,update,delete on public.owner_bank_accounts from authenticated;
revoke insert,update,delete on public.owner_fund_transfers from authenticated;
grant select on public.owner_bank_accounts,public.owner_fund_transfers to authenticated;
create or replace function public.save_owner_bank_account(p_bank_name text,p_account_number text,p_account_holder text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_id uuid;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if nullif(trim(p_bank_name),'') is null or nullif(trim(p_account_number),'') is null or nullif(trim(p_account_holder),'') is null then raise exception 'Nama bank, nomor rekening, dan nama pemilik wajib diisi'; end if;
 insert into public.owner_bank_accounts(bank_name,account_number,account_holder,created_by)
 values(trim(p_bank_name),regexp_replace(trim(p_account_number),'[^0-9]','','g'),trim(p_account_holder)) returning id into v_id;
 return v_id;
end;$function$;
revoke all on function public.save_owner_bank_account(text,text,text) from public,anon;
grant execute on function public.save_owner_bank_account(text,text,text) to authenticated;
create or replace function public.post_owner_transfer(p_date date,p_amount numeric,p_owner_bank_account_id uuid,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_user uuid:=auth.uid(); v_balance numeric(16,2); v_journal uuid; v_transfer uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_date is null or p_amount is null or p_amount<=0 or p_owner_bank_account_id is null or nullif(trim(p_description),'') is null then raise exception 'Data setoran Owner tidak valid'; end if;
 if not exists(select 1 from public.owner_bank_accounts where id=p_owner_bank_account_id and is_active) then raise exception 'Rekening Owner tidak ditemukan atau tidak aktif'; end if;
 if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then raise exception 'Tanggal setoran berada pada periode yang sudah ditutup'; end if;
 perform pg_advisory_xact_lock(hashtext('owner_fund_transfer'));
 select coalesce(sum(l.debit-l.credit),0) into v_balance from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code='1000' and j.status='POSTED';
 if p_amount>v_balance then raise exception 'Saldo Kas/Bank Toko tidak mencukupi. Tersedia: %',greatest(v_balance,0); end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,trim(p_description),'OWNER_TRANSFER',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo) values(v_journal,'3000',p_amount,0,'Setoran dana ke rekening Owner'),(v_journal,'1000',0,p_amount,'Pengeluaran Kas/Bank Toko untuk Owner');
 insert into public.owner_fund_transfers(transfer_date,amount,owner_bank_account_id,description,journal_id,created_by) values(p_date,p_amount,p_owner_bank_account_id,trim(p_description),v_journal,v_user) returning id into v_transfer;
 update public.accounting_journals set source_id=v_transfer where id=v_journal;
 return v_transfer;
end;$function$;
revoke all on function public.post_owner_transfer(date,numeric,uuid,text) from public,anon;
grant execute on function public.post_owner_transfer(date,numeric,uuid,text) to authenticated;

revoke all on function public.post_profit_withdrawal(date,numeric,text,text) from public,anon,authenticated;
revoke all on function private.post_profit_withdrawal(date,numeric,text,text) from public,anon,authenticated;
