begin;

update public.accounting_accounts
set name = 'Setoran Owner'
where code = '3200';

alter table public.accounting_journals
  drop constraint if exists accounting_journals_source_type_check;

alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (source_type = any (array[
    'OPENING_CAPITAL','OWNER_CAPITAL','OWNER_TRANSFER',
    'OPERATING_EXPENSE','PROFIT_WITHDRAWAL','SALES',
    'STOCK_OPNAME','STOCK_INPUT','CLOSEBOOK','INVESTOR_CAPITAL',
    'CASH_FLOW','SUPPLIER_RETURN','SUPPLIER_RETURN_REFUND',
    'CUSTOMER_RETURN','CUSTOMER_RETURN_REFUND',
    'CUSTOMER_RETURN_REVERSAL','CUSTOMER_BUYBACK',
    'UNIT_PURCHASE_PAYABLE_SETTLEMENT'
  ]::text[]));

create or replace function public.post_owner_transfer(
  p_date date,
  p_amount numeric,
  p_owner_bank_account_id uuid,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_available_profit numeric(16,2);
  v_cash_balance numeric(16,2);
  v_journal uuid;
  v_transfer uuid;
  v_num text;
begin
  if v_user is null or not exists (
    select 1 from public.user_profiles
    where user_id = v_user and is_active
  ) then
    raise exception 'Akun tidak aktif';
  end if;

  if p_amount is null or p_amount <= 0
     or p_owner_bank_account_id is null
     or nullif(trim(coalesce(p_description,'')), '') is null then
    raise exception 'Data Setoran Owner tidak valid';
  end if;

  if not exists (
    select 1 from public.owner_bank_accounts
    where id = p_owner_bank_account_id and is_active
  ) then
    raise exception 'Rekening Owner tidak ditemukan atau tidak aktif';
  end if;

  if exists (
    select 1 from public.accounting_closebooks
    where v_date between period_start and period_end
  ) then
    raise exception 'Tanggal Setoran Owner berada pada periode yang sudah ditutup';
  end if;

  perform pg_advisory_xact_lock(hashtext('owner_profit_distribution'));

  select greatest(
    0,
    coalesce(sum(l.credit-l.debit) filter (where l.account_code='4000'),0)
    - coalesce(sum(l.debit-l.credit) filter (where l.account_code='5000'),0)
    - coalesce(sum(l.debit-l.credit) filter (where l.account_code='3200'),0)
  )
  into v_available_profit
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where j.status='POSTED';

  if p_amount > v_available_profit then
    raise exception 'Setoran Owner melebihi saldo laba tersedia. Tersedia: %', v_available_profit;
  end if;

  select coalesce(sum(l.debit-l.credit),0)
  into v_cash_balance
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where l.account_code='1000' and j.status='POSTED';

  if p_amount > v_cash_balance then
    raise exception 'Saldo Kas/Bank Toko tidak mencukupi. Tersedia: %', greatest(v_cash_balance,0);
  end if;

  v_num := 'JRN-' || to_char(v_date,'YYYYMMDD') || '-' ||
    lpad(nextval('public.accounting_journal_number_seq')::text,6,'0');

  insert into public.accounting_journals(
    journal_number,journal_date,description,source_type,created_by
  )
  values (
    v_num,v_date,trim(p_description),'OWNER_TRANSFER',v_user
  )
  returning id into v_journal;

  insert into public.accounting_journal_lines(
    journal_id,account_code,debit,credit,memo
  )
  values
    (v_journal,'3200',p_amount,0,'Setoran Owner dari laba usaha'),
    (v_journal,'1000',0,p_amount,'Dana diserahkan kepada Owner melalui Kas/Bank Toko');

  insert into public.owner_fund_transfers(
    transfer_date,amount,owner_bank_account_id,description,journal_id,created_by
  )
  values (
    v_date,p_amount,p_owner_bank_account_id,trim(p_description),v_journal,v_user
  )
  returning id into v_transfer;

  update public.accounting_journals
  set source_id=v_transfer
  where id=v_journal;

  return v_transfer;
end;
$function$;

drop function if exists public.post_profit_withdrawal(date,numeric,text,text);
drop function if exists private.post_profit_withdrawal(date,numeric,text,text);

comment on table public.accounting_profit_withdrawals is
  'Tabel arsip legacy Penarikan Laba. Tidak digunakan oleh alur Setoran Owner baru.';
comment on function public.post_owner_transfer(date,numeric,uuid,text) is
  'Mencatat Setoran Owner sebagai pengambilan laba: debit akun 3200 Setoran Owner dan kredit akun 1000 Kas/Bank Toko.';

commit;
