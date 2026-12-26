create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path to ''
as $function$
with account_balances as (
  select a.code,a.account_type,
    coalesce(sum(l.debit) filter(where j.status='POSTED'),0) debit,
    coalesce(sum(l.credit) filter(where j.status='POSTED'),0) credit
  from public.accounting_accounts a
  left join public.accounting_journal_lines l on l.account_code=a.code
  left join public.accounting_journals j on j.id=l.journal_id
  group by a.code,a.account_type
),
profit as (
  select
    coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)
      - coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0) as amount,
    coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0) as withdrawn
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where j.status='POSTED'
)
select jsonb_build_object(
  'capital',coalesce((select debit-credit from account_balances where code='1200'),0)+coalesce((select debit-credit from account_balances where code='1210'),0),
  'total_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET'),0),
  'cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'store_cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'store_bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'owner_cash',coalesce((select debit-credit from account_balances where code='1200'),0),
  'owner_bank',coalesce((select debit-credit from account_balances where code='1210'),0),
  'inventory',coalesce((select debit-credit from account_balances where code='1100'),0),
  'other_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET' and code not in ('1000','1010','1100','1200','1210')),0),
  'revenue',coalesce((select credit-debit from account_balances where code='4000'),0),
  'cogs',coalesce((select debit-credit from account_balances where code='5000'),0),
  'expenses',0,
  'operating_profit',profit.amount,
  'closed_profit',profit.amount,
  'withdrawn_profit',profit.withdrawn,
  'available_profit',greatest(0,profit.amount-profit.withdrawn)
)
from profit;
$function$;

create or replace function public.get_sales_daily_summary(p_start timestamptz,p_end timestamptz)
returns jsonb
language sql
stable
set search_path to ''
as $function$
with tx as (
 select id,total_amount,total_cost
 from public.sales_transactions
 where p_start is not null and p_end is not null and p_start<p_end
   and created_at>=p_start and created_at<p_end
),
payment as (
 select p.method,sum(p.amount) amount
 from public.sales_payment_lines p join tx on tx.id=p.transaction_id
 group by p.method
),
units as (
 select count(*)::bigint total
 from public.sales_transaction_items i join tx on tx.id=i.transaction_id
),
withdrawal as (
 select coalesce(sum(l.debit-l.credit),0) amount
 from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED' and l.account_code='3200'
   and j.journal_date >= (p_start at time zone 'Asia/Jakarta')::date
   and j.journal_date < (p_end at time zone 'Asia/Jakarta')::date
),
totals as (
 select coalesce(sum(total_amount),0) revenue,
        coalesce(sum(total_cost),0) cost
 from tx
),
margin as (
 select revenue-cost amount from totals
)
select jsonb_build_object(
 'transaction_count',(select count(*) from tx),
 'unit_count',(select total from units),
 'revenue',totals.revenue,
 'cost',totals.cost,
 'margin',margin.amount,
 'profit',margin.amount,
 'available_profit',greatest(0,margin.amount-withdrawal.amount),
 'cash',coalesce((select amount from payment where method='CASH'),0),
 'transfer',coalesce((select amount from payment where method='TRANSFER'),0)
)
from totals cross join margin cross join withdrawal;
$function$;

create or replace function private.post_profit_withdrawal(p_date date,p_amount numeric,p_description text,p_account_code text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_user uuid:=auth.uid();
 v_available_profit numeric(16,2);
 v_cash_balance numeric(16,2);
 v_withdrawal uuid;
 v_journal uuid;
 v_num text;
begin
 if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
  raise exception 'Akun tidak aktif';
 end if;
 if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null or p_account_code not in ('1000','1010') then
  raise exception 'Data penarikan laba tidak valid';
 end if;
 if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then
  raise exception 'Tanggal penarikan berada pada periode yang sudah ditutup';
 end if;
 perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));
 select greatest(0,
   coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)
   -coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0)
   -coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0)
 ) into v_available_profit
 from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where j.status='POSTED';
 if p_amount>v_available_profit then
  raise exception 'Penarikan melebihi margin tersedia menurut Buku Besar. Tersedia: %',v_available_profit;
 end if;
 select coalesce(sum(l.debit-l.credit),0) into v_cash_balance
 from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where l.account_code=p_account_code and j.status='POSTED';
 if p_amount>v_cash_balance then
  raise exception 'Saldo akun % tidak mencukupi. Tersedia: %',p_account_code,greatest(v_cash_balance,0);
 end if;
 v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
 insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
 values(v_num,p_date,p_description,'PROFIT_WITHDRAWAL',v_user) returning id into v_journal;
 insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
 values(v_journal,'3200',p_amount,0,'Penarikan laba'),
       (v_journal,p_account_code,0,p_amount,'Penyerahan laba dari kas/bank toko kepada Owner');
 insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by)
 values(p_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
 update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
 return v_withdrawal;
end;
$function$;

create or replace function public.post_profit_withdrawal(p_date date,p_amount numeric,p_description text,p_account_code text)
returns uuid
language sql
security definer
set search_path to ''
as $function$
 select private.post_profit_withdrawal($1,$2,$3,$4);
$function$;
