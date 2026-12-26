begin;

-- Keep database reset independent from the retired withdrawal table.
create or replace function public.reset_operational_data()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_active boolean;
begin
  if v_user_id is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;

  select access_role, is_active into v_role, v_active
  from public.user_profiles where user_id = v_user_id;

  if not found or v_active is distinct from true or v_role <> 'SUPER_ADMIN' then
    raise exception 'Hanya akun SUPER_ADMIN aktif yang dapat mereset database.';
  end if;

  truncate table
    public.accounting_journal_lines,
    public.capital_cash_movements,
    public.cash_flow_transactions,
    public.customer_returns,
    public.inventory_unit_purchase_funding,
    public.inventory_unit_audit,
    public.inventory_units,
    public.investor_capital_realizations,
    public.investor_capital_commitments,
    public.owner_fund_transfers,
    public.product_variants,
    public.sales_invoices,
    public.sales_payment_lines,
    public.sales_tradeins,
    public.sales_transaction_items,
    public.sales_transactions,
    public.stock_ledger,
    public.stock_opname_lines,
    public.stock_opname_sessions,
    public.stock_receipt_items,
    public.stock_receipts,
    public.supplier_return_items,
    public.supplier_returns,
    public.accounting_closebooks,
    public.accounting_journals,
    public.products
  restart identity;

  return jsonb_build_object(
    'success', true,
    'message', 'Data operasional berhasil direset.',
    'preserved', jsonb_build_array('user_profiles', 'accounting_accounts', 'owner_bank_accounts'),
    'reset_at', now()
  );
end;
$function$;

-- The old period-close RPC created a separate journal step and credited 3100.
-- Sales margin is now read from completed sales, without a period-close action.
drop function if exists public.close_accounting_period(date,date);
drop function if exists private.close_accounting_period(date,date);

-- The legacy withdrawal table is empty and no longer has active callers.
drop table if exists public.accounting_profit_withdrawals;

-- Retired workflow source labels are not accepted for new journals.
alter table public.accounting_journals
  drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (source_type = any (array[
    'OPENING_CAPITAL','OWNER_CAPITAL','OWNER_TRANSFER',
    'OPERATING_EXPENSE','SALES','STOCK_OPNAME','STOCK_INPUT',
    'INVESTOR_CAPITAL','CASH_FLOW','SUPPLIER_RETURN',
    'SUPPLIER_RETURN_REFUND','CUSTOMER_RETURN',
    'CUSTOMER_RETURN_REFUND','CUSTOMER_RETURN_REVERSAL',
    'CUSTOMER_BUYBACK','UNIT_PURCHASE_PAYABLE_SETTLEMENT',
    'STOCK_ADJUSTMENT'
  ]::text[]));

-- Expose retained margin as a live calculation, not a closebook posting.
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
), profit as (
  select coalesce(sum(l.credit-l.debit) filter(where l.account_code='4000'),0)
           - coalesce(sum(l.debit-l.credit) filter(where l.account_code='5000'),0) amount,
         coalesce(sum(l.debit-l.credit) filter(where l.account_code='3200'),0) withdrawn
  from public.accounting_journal_lines l
  join public.accounting_journals j on j.id=l.journal_id
  where j.status='POSTED'
), purchase_payables as (
  select coalesce(sum(outstanding_amount),0) amount
  from public.inventory_unit_purchase_funding
  where outstanding_amount>0
)
select jsonb_build_object(
  'capital',coalesce((select credit-debit from account_balances where code='3000'),0),
  'total_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET'),0),
  'cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'bank',0,
  'store_cash',coalesce((select debit-credit from account_balances where code='1000'),0),
  'store_bank',0,
  'unpaid_unit_purchase',purchase_payables.amount,
  'net_store_cash',coalesce((select debit-credit from account_balances where code='1000'),0)-purchase_payables.amount,
  'owner_cash',0,'owner_bank',0,
  'inventory',coalesce((select debit-credit from account_balances where code='1100'),0),
  'other_assets',coalesce((select sum(debit-credit) from account_balances where account_type='ASSET' and code not in ('1000','1100')),0),
  'revenue',coalesce((select credit-debit from account_balances where code='4000'),0),
  'cogs',coalesce((select debit-credit from account_balances where code='5000'),0),
  'expenses',0,
  'operating_profit',profit.amount,
  'closed_profit',profit.amount,
  'saldo_laba',profit.amount-profit.withdrawn,
  'withdrawn_profit',profit.withdrawn,
  'available_profit',greatest(0,profit.amount-profit.withdrawn)
)
from profit cross join purchase_payables;
$function$;

comment on function public.get_accounting_summary() is
  'Saldo Laba dihitung langsung dari akumulasi Penjualan dikurangi HPP dan Setoran Owner; tidak memerlukan tutup buku atau posting terpisah.';

commit;
