-- Investor capital commitments and verified realizations.
create table if not exists public.investor_capital_commitments (
 id uuid primary key default gen_random_uuid(),
 investor_name text not null check(length(trim(investor_name)) between 2 and 160),
 commitment_amount numeric(16,2) not null check(commitment_amount > 0),
 commitment_date date not null default (timezone('Asia/Jakarta',now()))::date,
 notes text,
 status text not null default 'ACTIVE' check(status in ('ACTIVE','CLOSED','CANCELLED')),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.investor_capital_realizations (
 id uuid primary key default gen_random_uuid(),
 commitment_id uuid not null references public.investor_capital_commitments(id) on delete restrict,
 realization_type text not null check(realization_type in ('GOODS','CASH','BANK')),
 amount numeric(16,2) not null default 0 check(amount >= 0),
 receipt_id uuid unique references public.stock_receipts(id) on delete restrict,
 transaction_date date not null default (timezone('Asia/Jakarta',now()))::date,
 evidence_url text,
 notes text,
 status text not null default 'PENDING' check(status in ('PENDING','VERIFIED','CANCELLED')),
 verified_by uuid references auth.users(id),
 verified_at timestamptz,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 check ((realization_type='GOODS' and receipt_id is not null) or (realization_type in ('CASH','BANK') and receipt_id is null)),
 check ((realization_type='GOODS' and amount=0) or (realization_type in ('CASH','BANK') and amount>0))
);
create table if not exists public.capital_cash_movements (
 id uuid primary key default gen_random_uuid(),
 realization_id uuid not null unique references public.investor_capital_realizations(id) on delete restrict,
 account_code text not null check(account_code in ('1000','1010')),
 movement_type text not null default 'CAPITAL_IN' check(movement_type in ('CAPITAL_IN','TRANSFER','PURCHASE','OTHER_OUT')),
 amount numeric(16,2) not null check(amount>0),
 transaction_date date not null,
 evidence_url text not null check(length(trim(evidence_url))>0),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
alter table public.stock_receipts add column if not exists investor_realization_id uuid unique references public.investor_capital_realizations(id) on delete restrict;
create index if not exists investor_capital_realizations_commitment_idx on public.investor_capital_realizations(commitment_id,status);
create index if not exists capital_cash_movements_account_date_idx on public.capital_cash_movements(account_code,transaction_date);
alter table public.investor_capital_commitments enable row level security;
alter table public.investor_capital_realizations enable row level security;
alter table public.capital_cash_movements enable row level security;
drop policy if exists investor_capital_commitments_authenticated_read on public.investor_capital_commitments;
create policy investor_capital_commitments_authenticated_read on public.investor_capital_commitments for select to authenticated using (exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.is_active));
drop policy if exists investor_capital_realizations_authenticated_read on public.investor_capital_realizations;
create policy investor_capital_realizations_authenticated_read on public.investor_capital_realizations for select to authenticated using (exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.is_active));
drop policy if exists capital_cash_movements_authenticated_read on public.capital_cash_movements;
create policy capital_cash_movements_authenticated_read on public.capital_cash_movements for select to authenticated using (exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.is_active));
grant select on public.investor_capital_commitments,public.investor_capital_realizations,public.capital_cash_movements to authenticated;

create or replace function public.create_investor_capital_commitment(p_investor_name text,p_amount numeric,p_date date,p_notes text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 if length(trim(coalesce(p_investor_name,''))) not between 2 and 160 or p_amount<=0 then raise exception 'Data komitmen modal tidak valid'; end if;
 insert into public.investor_capital_commitments(investor_name,commitment_amount,commitment_date,notes,created_by)
 values(trim(p_investor_name),p_amount,p_date,nullif(trim(coalesce(p_notes,'')),''),v_user) returning id into v_id;
 return v_id;
end;$$;
revoke all on function public.create_investor_capital_commitment(text,numeric,date,text) from public,anon;
grant execute on function public.create_investor_capital_commitment(text,numeric,date,text) to authenticated;

create or replace function public.create_cash_capital_realization(p_commitment_id uuid,p_type text,p_amount numeric,p_date date,p_evidence_url text,p_notes text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_id uuid; v_remaining numeric;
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
 values(p_commitment_id,p_type,p_amount,p_date,trim(p_evidence_url),nullif(trim(coalesce(p_notes,'')),''),v_user) returning id into v_id;
 insert into public.capital_cash_movements(realization_id,account_code,amount,transaction_date,evidence_url,notes,created_by)
 values(v_id,case when p_type='CASH' then '1000' else '1010' end,p_amount,p_date,trim(p_evidence_url),p_notes,v_user);
 return v_id;
end;$$;
revoke all on function public.create_cash_capital_realization(uuid,text,numeric,date,text,text) from public,anon;
grant execute on function public.create_cash_capital_realization(uuid,text,numeric,date,text,text) to authenticated;

create or replace function public.verify_investor_capital_realization(p_realization_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_r public.investor_capital_realizations%rowtype; v_amount numeric(16,2); v_committed numeric(16,2); v_verified numeric(16,2);
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then raise exception 'Akun tidak aktif'; end if;
 select * into v_r from public.investor_capital_realizations where id=p_realization_id for update;
 if not found or v_r.status<>'PENDING' then raise exception 'Realisasi tidak tersedia untuk verifikasi'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_r.commitment_id::text,0));
 if v_r.realization_type='GOODS' then
  select coalesce(sum(unit_cost),0) into v_amount from public.stock_receipt_items where receipt_id=v_r.receipt_id;
  if v_amount<=0 or not exists(select 1 from public.stock_receipts where id=v_r.receipt_id and investor_realization_id=p_realization_id) then raise exception 'Penerimaan barang belum terhubung atau belum memiliki HPP'; end if;
 else
  v_amount:=v_r.amount;
  if not exists(select 1 from public.capital_cash_movements where realization_id=p_realization_id and evidence_url=v_r.evidence_url) then raise exception 'Transaksi kas/bank atau bukti tidak ditemukan'; end if;
 end if;
 select commitment_amount into v_committed from public.investor_capital_commitments where id=v_r.commitment_id and status='ACTIVE' for update;
 if v_committed is null then raise exception 'Komitmen tidak aktif'; end if;
 select coalesce(sum(case when status='VERIFIED' then amount when id=p_realization_id then v_amount else 0 end),0)
 into v_verified from public.investor_capital_realizations where commitment_id=v_r.commitment_id;
 if v_verified>v_committed then raise exception 'Total realisasi melampaui komitmen'; end if;
 update public.investor_capital_realizations set amount=v_amount,status='VERIFIED',verified_by=v_user,verified_at=now() where id=p_realization_id;
 return jsonb_build_object('realization_id',p_realization_id,'verified_amount',v_amount,'status','VERIFIED');
end;$$;
revoke all on function public.verify_investor_capital_realization(uuid) from public,anon;
grant execute on function public.verify_investor_capital_realization(uuid) to authenticated;

create or replace function public.get_investor_capital_summary()
returns jsonb language sql stable security invoker set search_path=''
as $$
 select jsonb_build_object(
 'committed',coalesce((select sum(commitment_amount) from public.investor_capital_commitments where status='ACTIVE'),0),
 'verified_goods',coalesce((select sum(r.amount) from public.investor_capital_realizations r where r.status='VERIFIED' and r.realization_type='GOODS'),0),
 'verified_cash',coalesce((select sum(r.amount) from public.investor_capital_realizations r where r.status='VERIFIED' and r.realization_type='CASH'),0),
 'verified_bank',coalesce((select sum(r.amount) from public.investor_capital_realizations r where r.status='VERIFIED' and r.realization_type='BANK'),0),
 'verified_total',coalesce((select sum(amount) from public.investor_capital_realizations where status='VERIFIED'),0)
 );$$;
revoke all on function public.get_investor_capital_summary() from public,anon;
grant execute on function public.get_investor_capital_summary() to authenticated;
