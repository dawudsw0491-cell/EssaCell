begin;

create or replace function private.create_sales_accounting_journal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tx public.sales_transactions%rowtype;
  v_paid numeric(16,2);
  v_trade_value numeric(16,2);
  v_journal uuid;
  v_num text;
  v_payment record;
begin
  select * into v_tx
  from public.sales_transactions
  where id = new.transaction_id;

  if not found then
    raise exception 'Transaksi penjualan tidak ditemukan';
  end if;

  select coalesce(sum(amount), 0)
  into v_paid
  from public.sales_payment_lines
  where transaction_id = new.transaction_id;

  select coalesce(sum(trade_in_value), 0)
  into v_trade_value
  from public.sales_tradeins
  where transaction_id = new.transaction_id;

  if v_paid + v_trade_value <> v_tx.total_amount then
    return new;
  end if;

  if exists (
    select 1 from public.accounting_journals
    where source_type = 'SALES' and source_id = new.transaction_id
  ) then
    return new;
  end if;

  v_num := 'JRN-' ||
    to_char((v_tx.created_at at time zone 'Asia/Jakarta')::date, 'YYYYMMDD') ||
    '-' || lpad(nextval('public.accounting_journal_number_seq')::text, 6, '0');

  insert into public.accounting_journals
    (journal_number, journal_date, description, source_type, source_id, created_by)
  values
    (v_num, (v_tx.created_at at time zone 'Asia/Jakarta')::date,
     'Penjualan ' || v_tx.transaction_number, 'SALES', v_tx.id, v_tx.created_by)
  returning id into v_journal;

  for v_payment in
    select method, sum(amount) as amount
    from public.sales_payment_lines
    where transaction_id = new.transaction_id
    group by method
  loop
    insert into public.accounting_journal_lines
      (journal_id, account_code, debit, credit, memo)
    values
      (v_journal,
       case v_payment.method
         when 'TRANSFER' then '1010'
         when 'PAYLATER' then '1020'
         else '1000'
       end,
       v_payment.amount, 0, 'Penerimaan metode ' || v_payment.method);
  end loop;

  if v_trade_value > 0 then
    insert into public.accounting_journal_lines
      (journal_id, account_code, debit, credit, memo)
    values
      (v_journal, '1100', v_trade_value, 0, 'Persediaan masuk dari trade-in');
  end if;

  insert into public.accounting_journal_lines
    (journal_id, account_code, debit, credit, memo)
  values
    (v_journal, '4000', 0, v_tx.total_amount, 'Pendapatan penjualan');

  if v_tx.total_cost > 0 then
    insert into public.accounting_journal_lines
      (journal_id, account_code, debit, credit, memo)
    values
      (v_journal, '5000', v_tx.total_cost, 0, 'Harga pokok penjualan'),
      (v_journal, '1100', 0, v_tx.total_cost, 'Pengurangan nilai persediaan');
  end if;

  return new;
end;
$function$;

drop trigger if exists sales_tradeins_accounting_journal on public.sales_tradeins;
create trigger sales_tradeins_accounting_journal
after insert on public.sales_tradeins
for each row execute function private.create_sales_accounting_journal();

drop function if exists public.post_profit_withdrawal(date, numeric, text);
drop function if exists private.post_profit_withdrawal(date, numeric, text);

create function private.post_profit_withdrawal(
  p_date date,
  p_amount numeric,
  p_description text,
  p_account_code text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_available_profit numeric(16,2);
  v_cash_balance numeric(16,2);
  v_withdrawal uuid;
  v_journal uuid;
  v_num text;
begin
  if v_user is null or not exists (
    select 1 from public.user_profiles
    where user_id = v_user and is_active
  ) then
    raise exception 'Akun tidak aktif';
  end if;

  if p_amount is null or p_amount <= 0
     or nullif(trim(p_description), '') is null
     or p_account_code not in ('1000', '1010') then
    raise exception 'Data penarikan tidak valid';
  end if;

  if exists (
    select 1 from public.accounting_closebooks
    where p_date between period_start and period_end
  ) then
    raise exception 'Tanggal penarikan berada pada periode yang sudah di-closebook';
  end if;

  perform pg_advisory_xact_lock(hashtext('accounting_profit_withdrawal'));

  select coalesce(sum(total_amount - total_cost), 0)
  into v_available_profit
  from public.sales_transactions;

  select v_available_profit - coalesce(sum(amount), 0)
  into v_available_profit
  from public.accounting_profit_withdrawals;

  if p_amount > v_available_profit then
    raise exception 'Penarikan melebihi margin berjalan setelah penarikan sebelumnya. Tersedia: %', greatest(v_available_profit, 0);
  end if;

  select coalesce(sum(l.debit - l.credit), 0)
  into v_cash_balance
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id = l.journal_id
  where l.account_code = p_account_code
    and j.status = 'POSTED';

  if p_amount > v_cash_balance then
    raise exception 'Saldo akun % tidak mencukupi. Tersedia: %', p_account_code, greatest(v_cash_balance, 0);
  end if;

  v_num := 'JRN-' || to_char(p_date, 'YYYYMMDD') || '-' ||
    lpad(nextval('public.accounting_journal_number_seq')::text, 6, '0');

  insert into public.accounting_journals
    (journal_number, journal_date, description, source_type, created_by)
  values
    (v_num, p_date, p_description, 'PROFIT_WITHDRAWAL', v_user)
  returning id into v_journal;

  insert into public.accounting_journal_lines
    (journal_id, account_code, debit, credit, memo)
  values
    (v_journal, '3200', p_amount, 0, 'Penarikan laba'),
    (v_journal, p_account_code, 0, p_amount,
     case p_account_code when '1000' then 'Pengeluaran kas' else 'Pengeluaran bank' end);

  insert into public.accounting_profit_withdrawals
    (withdrawal_date, amount, description, journal_id, created_by)
  values
    (p_date, p_amount, p_description, v_journal, v_user)
  returning id into v_withdrawal;

  update public.accounting_journals
  set source_id = v_withdrawal
  where id = v_journal;

  return v_withdrawal;
end;
$function$;

create function public.post_profit_withdrawal(
  p_date date,
  p_amount numeric,
  p_description text,
  p_account_code text
)
returns uuid
language sql
security definer
set search_path = ''
as $function$
  select private.post_profit_withdrawal($1, $2, $3, $4);
$function$;

revoke all on function public.post_profit_withdrawal(date, numeric, text, text) from public, anon;
grant execute on function public.post_profit_withdrawal(date, numeric, text, text) to authenticated;

commit;