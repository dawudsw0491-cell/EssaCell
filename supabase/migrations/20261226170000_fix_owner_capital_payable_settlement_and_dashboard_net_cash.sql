-- Allow automatic unit-purchase payable settlement journals and expose net store cash position.
alter table public.accounting_journals
  drop constraint if exists accounting_journals_source_type_check;

alter table public.accounting_journals
  add constraint accounting_journals_source_type_check
  check (source_type = any (array[
    'OPENING_CAPITAL','OWNER_CAPITAL','OPERATING_EXPENSE','PROFIT_WITHDRAWAL',
    'SALES','STOCK_OPNAME','STOCK_INPUT','CLOSEBOOK','INVESTOR_CAPITAL',
    'CASH_FLOW','SUPPLIER_RETURN','SUPPLIER_RETURN_REFUND','CUSTOMER_RETURN',
    'CUSTOMER_RETURN_REFUND','CUSTOMER_RETURN_REVERSAL','CUSTOMER_BUYBACK',
    'UNIT_PURCHASE_PAYABLE_SETTLEMENT'
  ]::text[]));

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
  'expenses',0,'operating_profit',profit.amount,'closed_profit',profit.amount,
  'withdrawn_profit',profit.withdrawn,'available_profit',greatest(0,profit.amount-profit.withdrawn)
)
from profit cross join purchase_payables;
$function$;
