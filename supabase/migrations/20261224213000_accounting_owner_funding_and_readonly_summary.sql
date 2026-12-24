create or replace function private.post_owner_capital(
  p_date date,
  p_amount numeric,
  p_account_code text,
  p_description text
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid:=auth.uid();
  v_journal uuid;
  v_num text;
begin
  if v_user is null or not exists(select 1 from public.user_profiles where user_id=v_user and is_active) then
    raise exception 'Akun tidak aktif';
  end if;
  if p_amount is null or p_amount<=0 or p_account_code not in ('1200','1210') or nullif(trim(p_description),'') is null then
    raise exception 'Data setoran modal Owner tidak valid';
  end if;
  v_num:='JRN-'||to_char(p_date,'YYYYMMDD')||'-'||lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');
  insert into public.accounting_journals(journal_number,journal_date,description,source_type,created_by)
  values(v_num,p_date,p_description,'OWNER_CAPITAL',v_user) returning id into v_journal;
  insert into public.accounting_journal_lines(journal_id,account_code,debit,credit,memo)
  values(v_journal,p_account_code,p_amount,0,'Setoran modal Owner'),(v_journal,'3000',0,p_amount,'Penambahan modal Owner');
  return v_journal;
end;
$function$;

create or replace function public.post_owner_capital(
  p_date date,
  p_amount numeric,
  p_account_code text,
  p_description text
) returns uuid
language sql
set search_path to ''
as $function$
  select private.post_owner_capital($1,$2,$3,$4);
$function$;

revoke all on function public.post_owner_capital(date,numeric,text,text) from public, anon;
grant execute on function public.post_owner_capital(date,numeric,text,text) to authenticated;

create or replace function private.post_profit_withdrawal(
  p_date date,
  p_amount numeric,
  p_description text,
  p_account_code text
) returns uuid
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
  if p_amount is null or p_amount<=0 or nullif(trim(p_description),'') is null
     or p_account_code not in ('1000','1010','1200','1210') then
    raise exception 'Data penarikan tidak valid';
  end if;
  if exists(select 1 from public.accounting_closebooks where p_date between period_start and period_end) then
    raise exception 'Tanggal penarikan berada pada periode yang sudah di-closebook';
  end if;
  perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));
  select coalesce(sum(total_amount-total_cost),0) into v_available_profit from public.sales_transactions;
  select v_available_profit-coalesce(sum(amount),0) into v_available_profit from public.accounting_profit_withdrawals;
  if p_amount>v_available_profit then
    raise exception 'Penarikan melebihi margin berjalan setelah penarikan sebelumnya. Tersedia: %',greatest(v_available_profit,0);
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
         (v_journal,p_account_code,0,p_amount,'Penarikan dari akun sumber dana');
  insert into public.accounting_profit_withdrawals(withdrawal_date,amount,description,journal_id,created_by)
  values(p_date,p_amount,p_description,v_journal,v_user) returning id into v_withdrawal;
  update public.accounting_journals set source_id=v_withdrawal where id=v_journal;
  return v_withdrawal;
end;
$function$;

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
sales as (
  select coalesce(sum(total_amount),0) revenue,coalesce(sum(total_cost),0) cogs
  from public.sales_transactions
),
live_profit as (
  select coalesce(sum(total_amount-total_cost),0) amount from public.sales_transactions
),
withdrawn as (
  select coalesce(sum(amount),0) amount from public.accounting_profit_withdrawals
)
select jsonb_build_object(
  'capital',coalesce((select credit-debit from account_balances where code='3000'),0),
  'cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'store_cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'store_bank',coalesce((select debit-credit from account_balances where code='1010'),0),
  'owner_cash',coalesce((select debit-credit from account_balances where code='1200'),0),
  'owner_bank',coalesce((select debit-credit from account_balances where code='1210'),0),
  'inventory',coalesce((select debit-credit from account_balances where code='1100'),0),
  'other_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET' and code not in ('1000','1010','1100','1200','1210')),0),
  'revenue',sales.revenue,
  'cogs',sales.cogs,
  'expenses',0,
  'operating_profit',sales.revenue-sales.cogs,
  'closed_profit',live_profit.amount,
  'withdrawn_profit',withdrawn.amount,
  'available_profit',live_profit.amount-withdrawn.amount
)
from sales,live_profit,withdrawn;
$function$;
