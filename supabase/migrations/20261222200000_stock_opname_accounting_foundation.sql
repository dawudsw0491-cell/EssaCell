-- Stock opname and accounting foundation: keep inventory status vocabulary to AVAILABLE/SOLD only.
alter table public.inventory_units add column if not exists is_present boolean not null default true;
update public.inventory_units set is_present=false where status in ('RETURNED_OUT','VOIDED');
alter table public.inventory_units drop constraint if exists inventory_units_status_check;
alter table public.inventory_units add constraint inventory_units_status_check check(status in ('AVAILABLE','SOLD'));
create index if not exists inventory_units_present_status_idx on public.inventory_units(status,is_present,variant_id);

create table if not exists public.stock_opname_sessions(
 id uuid primary key default gen_random_uuid(),
 opname_number text not null unique,
 opname_date date not null default (timezone('Asia/Jakarta',now()))::date,
 notes text,
 status text not null default 'DRAFT' check(status in ('DRAFT','POSTED','CANCELLED')),
 expected_units integer not null default 0,
 counted_units integer not null default 0,
 missing_units integer not null default 0,
 created_by uuid not null references auth.users(id),
 posted_by uuid references auth.users(id),
 posted_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.stock_opname_lines(
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.stock_opname_sessions(id) on delete cascade,
 inventory_unit_id uuid not null references public.inventory_units(id) on delete restrict,
 product_id uuid not null references public.products(id),
 variant_id uuid not null references public.product_variants(id),
 identifier text not null,
 is_counted boolean not null default false,
 unique(session_id,inventory_unit_id)
);
alter table public.stock_opname_sessions enable row level security;
alter table public.stock_opname_lines enable row level security;
drop policy if exists stock_opname_sessions_authenticated_all on public.stock_opname_sessions;
create policy stock_opname_sessions_authenticated_all on public.stock_opname_sessions for all to authenticated using(true) with check(true);
drop policy if exists stock_opname_lines_authenticated_all on public.stock_opname_lines;
create policy stock_opname_lines_authenticated_all on public.stock_opname_lines for all to authenticated using(true) with check(true);
grant select,insert,update,delete on public.stock_opname_sessions,public.stock_opname_lines to authenticated;

create or replace function public.create_stock_opname(p_notes text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 v_num:='OPN-'||to_char(timezone('Asia/Jakarta',now()),'YYYYMMDD')||'-'||lpad(nextval('public.sales_transaction_number_seq')::text,6,'0');
 insert into public.stock_opname_sessions(opname_number,notes,created_by) values(v_num,nullif(trim(coalesce(p_notes,'')),''),v_user) returning id into v_id;
 insert into public.stock_opname_lines(session_id,inventory_unit_id,product_id,variant_id,identifier)
 select v_id,iu.id,iu.product_id,iu.variant_id,iu.identifier from public.inventory_units iu
 where iu.status='AVAILABLE' and iu.is_present=true;
 update public.stock_opname_sessions s set expected_units=(select count(*) from public.stock_opname_lines l where l.session_id=v_id) where s.id=v_id;
 return v_id;
end;$$;
revoke all on function public.create_stock_opname(text) from public,anon;
grant execute on function public.create_stock_opname(text) to authenticated;

create or replace function public.set_stock_opname_count(p_session_id uuid,p_inventory_unit_id uuid,p_counted boolean)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 update public.stock_opname_lines l set is_counted=p_counted
 from public.stock_opname_sessions s
 where l.session_id=p_session_id and l.inventory_unit_id=p_inventory_unit_id and l.session_id=s.id and s.status='DRAFT';
 if not found then raise exception 'Baris opname tidak ditemukan atau sesi sudah ditutup'; end if;
end;$$;
revoke all on function public.set_stock_opname_count(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_stock_opname_count(uuid,uuid,boolean) to authenticated;

create or replace function public.post_stock_opname(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_s public.stock_opname_sessions%rowtype; v_missing integer; v_line record; v_counted integer;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_s from public.stock_opname_sessions where id=p_session_id for update;
 if not found or v_s.status<>'DRAFT' then raise exception 'Sesi opname tidak tersedia untuk posting'; end if;
 select count(*) filter(where not is_counted),count(*) filter(where is_counted) into v_missing,v_counted from public.stock_opname_lines where session_id=p_session_id;
 for v_line in select l.*,iu.status,iu.is_present,iu.acquisition_cost from public.stock_opname_lines l join public.inventory_units iu on iu.id=l.inventory_unit_id where l.session_id=p_session_id and not l.is_counted for update of iu loop
   if v_line.status<>'AVAILABLE' or not v_line.is_present then raise exception 'Unit % sudah berubah sejak opname dimulai',v_line.identifier; end if;
   update public.inventory_units set is_present=false where id=v_line.inventory_unit_id and status='AVAILABLE' and is_present=true;
   insert into public.stock_ledger(inventory_unit_id,product_id,variant_id,movement_type,direction,quantity,unit_cost,source_type,source_id,occurred_at,created_by)
   values(v_line.inventory_unit_id,v_line.product_id,v_line.variant_id,'STOCK_ADJUSTMENT',-1,1,v_line.acquisition_cost,'STOCK_OPNAME',p_session_id,now(),v_user);
 end loop;
 update public.stock_opname_sessions set status='POSTED',counted_units=v_counted,missing_units=v_missing,posted_by=v_user,posted_at=now() where id=p_session_id;
 return jsonb_build_object('session_id',p_session_id,'counted_units',v_counted,'missing_units',v_missing,'status','POSTED');
end;$$;
revoke all on function public.post_stock_opname(uuid) from public,anon;
grant execute on function public.post_stock_opname(uuid) to authenticated;

-- Accounting uses immutable journal entries; opening capital is a liability/equity credit and profit withdrawal never changes it.
create table if not exists public.accounting_accounts(
 code text primary key,
 name text not null,
 account_type text not null check(account_type in ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
 is_system boolean not null default true
);
insert into public.accounting_accounts(code,name,account_type) values
 ('1000','Kas','ASSET'),('1100','Persediaan','ASSET'),('3000','Modal','EQUITY'),
 ('3100','Saldo Laba','EQUITY'),('4000','Penjualan','REVENUE'),('5000','HPP','EXPENSE'),
 ('6000','Beban Operasional','EXPENSE'),('3200','Penarikan Laba','EQUITY')
on conflict(code) do update set name=excluded.name,account_type=excluded.account_type;

create table if not exists public.accounting_journals(
 id uuid primary key default gen_random_uuid(),
 journal_number text not null unique,
 journal_date date not null default (timezone('Asia/Jakarta',now()))::date,
 description text not null,
 source_type text not null check(source_type in ('OPENING_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES','STOCK_OPNAME','CLOSEBOOK')),
 source_id uuid,
 status text not null default 'POSTED' check(status in ('POSTED','REVERSED')),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(source_type,source_id)
);
create table if not exists public.accounting_journal_lines(
 id uuid primary key default gen_random_uuid(),
 journal_id uuid not null references public.accounting_journals(id) on delete restrict,
 account_code text not null references public.accounting_accounts(code),
 debit numeric(16,2) not null default 0 check(debit>=0),
 credit numeric(16,2) not null default 0 check(credit>=0),
 memo text,
 check((debit>0 and credit=0) or (credit>0 and debit=0))
);
create table if not exists public.accounting_expenses(
 id uuid primary key default gen_random_uuid(),
 expense_date date not null default (timezone('Asia/Jakarta',now()))::date,
 category text not null,
 description text not null,
 amount numeric(16,2) not null check(amount>0),
 payment_account text not null default '1000' references public.accounting_accounts(code),
 journal_id uuid references public.accounting_journals(id),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.accounting_closebooks(
 id uuid primary key default gen_random_uuid(),
 period_start date not null,
 period_end date not null,
 revenue numeric(16,2) not null,
 cogs numeric(16,2) not null,
 expenses numeric(16,2) not null,
 net_profit numeric(16,2) not null,
 closed_by uuid not null references auth.users(id),
 closed_at timestamptz not null default now(),
 unique(period_start,period_end),
 check(period_end>=period_start)
);
create table if not exists public.accounting_profit_withdrawals(
 id uuid primary key default gen_random_uuid(),
 withdrawal_date date not null default (timezone('Asia/Jakarta',now()))::date,
 amount numeric(16,2) not null check(amount>0),
 description text not null,
 journal_id uuid references public.accounting_journals(id),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.accounting_accounts enable row level security;
alter table public.accounting_journals enable row level security;
alter table public.accounting_journal_lines enable row level security;
alter table public.accounting_expenses enable row level security;
alter table public.accounting_closebooks enable row level security;
alter table public.accounting_profit_withdrawals enable row level security;
do $$ declare t text; begin foreach t in array array['accounting_accounts','accounting_journals','accounting_journal_lines','accounting_expenses','accounting_closebooks','accounting_profit_withdrawals'] loop
 execute format('drop policy if exists %I on public.%I',t||'_authenticated_all',t);
 execute format('create policy %I on public.%I for all to authenticated using(true) with check(true)',t||'_authenticated_all',t);
 execute format('grant select,insert,update,delete on public.%I to authenticated',t);
end loop; end $$;

create or replace function public.post_opening_capital(p_amount numeric,p_date date default (timezone('Asia/Jakarta',now()))::date)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 then raise exception 'Modal harus lebih besar dari nol'; end if;
 if exists(select 1 from public.accounting_journals where source_type='OPENING_CAPITAL') then raise exception 'Modal awal sudah pernah dicatat'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,'Pencatatan Modal Awal','OPENING_CAPITAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'1000',p_amount,0),(v_journal,'3000',0,p_amount);
 return v_journal;
end;$$;
revoke all on function public.post_opening_capital(numeric,date) from public,anon;
grant execute on function public.post_opening_capital(numeric,date) to authenticated;

create or replace function public.post_operating_expense(p_date date,p_category text,p_description text,p_amount numeric,p_payment_account text default '1000')
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_expense uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_category),'') is null or nullif(trim(p_description),'') is null then raise exception 'Data beban tidak valid'; end if;
 if p_payment_account not in ('1000') then raise exception 'Akun pembayaran belum didukung'; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'OPERATING_EXPENSE',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'6000',p_amount,0),(v_journal,p_payment_account,0,p_amount);
 insert into public.accounting_expenses(expense_date,category,description,amount,payment_account,journal_id,created_by) values(p_date,p_category,p_description,p_amount,p_payment_account,v_journal,v_user) returning id into v_expense;
 update public.accounting_journals set source_id=v_expense where id=v_journal;
 return v_expense;
end;$$;
revoke all on function public.post_operating_expense(date,text,text,numeric,text) from public,anon;
grant execute on function public.post_operating_expense(date,text,text,numeric,text) to authenticated;

create or replace function public.close_accounting_period(p_start date,p_end date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_revenue numeric(16,2); v_cogs numeric(16,2); v_expenses numeric(16,2); v_profit numeric(16,2);
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_end<p_start or p_end-p_start>9 then raise exception 'Closebook maksimal 10 hari kalender'; end if;
 if exists(select 1 from public.accounting_closebooks where daterange(period_start,period_end+1,'[)') && daterange(p_start,p_end+1,'[)')) then raise exception 'Periode closebook bertabrakan dengan periode yang sudah ditutup'; end if;
 select coalesce(sum(total_amount),0),coalesce(sum(total_cost),0) into v_revenue,v_cogs from public.sales_transactions where (created_at at time zone 'Asia/Jakarta')::date between p_start and p_end;
 select coalesce(sum(amount),0) into v_expenses from public.accounting_expenses where expense_date between p_start and p_end;
 v_profit:=v_revenue-v_cogs-v_expenses;
 insert into public.accounting_closebooks(period_start,period_end,revenue,cogs,expenses,net_profit,closed_by) values(p_start,p_end,v_revenue,v_cogs,v_expenses,v_profit,v_user);
 return jsonb_build_object('period_start',p_start,'period_end',p_end,'revenue',v_revenue,'cogs',v_cogs,'expenses',v_expenses,'net_profit',v_profit);
end;$$;
revoke all on function public.close_accounting_period(date,date) from public,anon;
grant execute on function public.close_accounting_period(date,date) to authenticated;

create or replace function public.post_profit_withdrawal(p_date date,p_amount numeric,p_description text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_available numeric(16,2); v_withdrawal uuid; v_journal uuid; v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if p_amount<=0 or nullif(trim(p_description),'') is null then raise exception 'Data penarikan tidak valid'; end if;
 select coalesce(sum(net_profit),0) into v_available from public.accounting_closebooks;
 select v_available-coalesce(sum(amount),0) into v_available from public.accounting_profit_withdrawals;
 if p_amount>v_available then raise exception 'Penarikan melebihi laba bersih yang sudah ditutup. Laba tersedia: %',v_available; end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.sales_invoice_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by) values(v_num,p_date,p_description,'PROFIT_WITHDRAWAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit) values(v_journal,'3200',p_amount,0),(v_journal,'1000',0,p_amount);
 insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by) values(p_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
 update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
 return v_withdrawal;
end;$$;
revoke all on function public.post_profit_withdrawal(date,numeric,text) from public,anon;
grant execute on function public.post_profit_withdrawal(date,numeric,text) to authenticated;

create or replace function public.get_accounting_summary()
returns jsonb language sql security invoker set search_path=''
as $$
with capital as(select coalesce(sum(credit-debit),0) amount from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id where l.account_code='3000' and j.status='POSTED'),
 sales as(select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs from public.sales_transactions),
 expenses as(select coalesce(sum(amount),0) amount from public.accounting_expenses),
 closed as(select coalesce(sum(net_profit),0) amount from public.accounting_closebooks),
 withdrawn as(select coalesce(sum(amount),0) amount from public.accounting_profit_withdrawals)
select jsonb_build_object('capital',capital.amount,'revenue',sales.revenue,'cogs',sales.cogs,'expenses',expenses.amount,'operating_profit',sales.revenue-sales.cogs-expenses.amount,'closed_profit',closed.amount,'withdrawn_profit',withdrawn.amount,'available_profit',closed.amount-withdrawn.amount)
from capital,sales,expenses,closed,withdrawn;
$$;
revoke all on function public.get_accounting_summary() from public,anon;
grant execute on function public.get_accounting_summary() to authenticated;
