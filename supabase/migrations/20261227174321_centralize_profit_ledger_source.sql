create or replace view public.accounting_profit_ledger
with (security_invoker = true)
as
with journal_effects as (
  select
    j.id,
    j.journal_number,
    j.journal_date,
    j.description,
    j.source_type,
    j.created_at,
    coalesce(sum(case
      when l.account_code = '4000' then l.credit - l.debit
      when l.account_code = '5000' then l.credit - l.debit
      else 0
    end), 0) as margin_effect,
    coalesce(sum(case
      when l.account_code = '3200' then l.debit - l.credit
      else 0
    end), 0) as owner_withdrawal
  from public.accounting_journals j
  join public.accounting_journal_lines l on l.journal_id = j.id
  where j.status = 'POSTED'
    and l.account_code in ('4000', '5000', '3200')
  group by j.id, j.journal_number, j.journal_date, j.description, j.source_type, j.created_at
)
select
  id as journal_id, journal_number, journal_date, description, source_type, created_at,
  'MARGIN'::text as movement_type,
  case when margin_effect < 0 then abs(margin_effect) else 0::numeric end as debit,
  case when margin_effect > 0 then margin_effect else 0::numeric end as credit,
  case
    when source_type = 'SALES' then 'Margin dari penjualan'
    when source_type = 'CUSTOMER_RETURN' then 'Pengurang margin dari retur penjualan'
    else 'Penyesuaian margin dari retur penjualan'
  end::text as memo
from journal_effects
where source_type in ('SALES', 'CUSTOMER_RETURN', 'CUSTOMER_RETURN_REVERSAL')
  and margin_effect <> 0
union all
select
  id as journal_id, journal_number, journal_date, description, source_type, created_at,
  'OWNER_TRANSFER'::text as movement_type,
  case when owner_withdrawal > 0 then owner_withdrawal else 0::numeric end as debit,
  case when owner_withdrawal < 0 then abs(owner_withdrawal) else 0::numeric end as credit,
  case when owner_withdrawal >= 0 then 'Setoran Owner' else 'Koreksi Setoran Owner' end::text as memo
from journal_effects
where source_type = 'OWNER_TRANSFER'
  and owner_withdrawal <> 0;

revoke all on public.accounting_profit_ledger from public, anon;
grant select on public.accounting_profit_ledger to authenticated;

create or replace function public.get_accounting_summary()
returns jsonb
language sql
stable
set search_path to ''
as $function$
with account_balances as (
  select a.code, a.account_type,
    coalesce(sum(l.debit) filter (where j.status = 'POSTED'), 0) as debit,
    coalesce(sum(l.credit) filter (where j.status = 'POSTED'), 0) as credit
  from public.accounting_accounts a
  left join public.accounting_journal_lines l on l.account_code = a.code
  left join public.accounting_journals j on j.id = l.journal_id
  group by a.code, a.account_type
),
profit as (
  select
    coalesce(sum(credit - debit) filter (where movement_type = 'MARGIN'), 0) as amount,
    coalesce(sum(debit - credit) filter (where movement_type = 'OWNER_TRANSFER'), 0) as withdrawn
  from public.accounting_profit_ledger
),
purchase_payables as (
  select coalesce(sum(outstanding_amount), 0) as amount
  from public.inventory_unit_purchase_funding
  where outstanding_amount > 0
)
select jsonb_build_object(
  'capital', coalesce((select credit - debit from account_balances where code = '3000'), 0),
  'total_assets', coalesce((select sum(debit - credit) from account_balances where account_type = 'ASSET'), 0),
  'cash', coalesce((select debit - credit from account_balances where code = '1000'), 0),
  'bank', 0,
  'store_cash', coalesce((select debit - credit from account_balances where code = '1000'), 0),
  'store_bank', 0,
  'unpaid_unit_purchase', purchase_payables.amount,
  'net_store_cash', coalesce((select debit - credit from account_balances where code = '1000'), 0) - purchase_payables.amount,
  'owner_cash', 0, 'owner_bank', 0,
  'inventory', coalesce((select debit - credit from account_balances where code = '1100'), 0),
  'other_assets', coalesce((select sum(debit - credit) from account_balances where account_type = 'ASSET' and code not in ('1000', '1100')), 0),
  'revenue', coalesce((select credit - debit from account_balances where code = '4000'), 0),
  'cogs', coalesce((select debit - credit from account_balances where code = '5000'), 0),
  'expenses', 0, 'operating_profit', profit.amount, 'closed_profit', profit.amount,
  'saldo_laba', profit.amount - profit.withdrawn,
  'withdrawn_profit', profit.withdrawn,
  'available_profit', greatest(0, profit.amount - profit.withdrawn)
)
from profit cross join purchase_payables;
$function$;

comment on view public.accounting_profit_ledger is
  'Sumber terpusat mutasi Saldo Laba 3100: margin dari jurnal penjualan/retur dan pengurangan dari Setoran Owner. Tidak membuat jurnal fisik tambahan.';
comment on function public.get_accounting_summary() is
  'Ringkasan keuangan Dashboard menggunakan sumber mutasi margin dan Setoran Owner yang sama dengan Buku Besar akun 3100.';
