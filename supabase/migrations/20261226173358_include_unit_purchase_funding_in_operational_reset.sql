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
    public.accounting_profit_withdrawals,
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
