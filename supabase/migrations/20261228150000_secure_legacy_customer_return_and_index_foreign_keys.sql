-- Restrict the obsolete customer-return overload and add indexes for uncovered foreign keys.
-- The current public RPC calls the seven-argument implementation; keep that path unchanged.
revoke execute on function private.create_customer_return(uuid, text, numeric, text, boolean, text) from public, anon, authenticated;

create index if not exists capital_cash_movements_created_by_idx on public.capital_cash_movements (created_by);
create index if not exists cash_flow_transactions_created_by_idx on public.cash_flow_transactions (created_by);
create index if not exists cash_flow_transactions_from_account_idx on public.cash_flow_transactions (from_account);
create index if not exists cash_flow_transactions_to_account_idx on public.cash_flow_transactions (to_account);
create index if not exists customer_returns_created_by_idx on public.customer_returns (created_by);
create index if not exists customer_returns_inventory_unit_id_idx on public.customer_returns (inventory_unit_id);
create index if not exists customer_returns_refund_account_code_idx on public.customer_returns (refund_account_code);
create index if not exists customer_returns_refund_journal_id_idx on public.customer_returns (refund_journal_id);
create index if not exists customer_returns_return_journal_id_idx on public.customer_returns (return_journal_id);
create index if not exists customer_returns_sales_transaction_id_idx on public.customer_returns (sales_transaction_id);
create index if not exists inventory_unit_purchase_funding_cancellation_journal_id_idx on public.inventory_unit_purchase_funding (cancellation_journal_id);
create index if not exists inventory_unit_purchase_funding_cancelled_by_idx on public.inventory_unit_purchase_funding (cancelled_by);
create index if not exists inventory_unit_purchase_funding_receipt_id_idx on public.inventory_unit_purchase_funding (receipt_id);
create index if not exists investor_capital_commitments_created_by_idx on public.investor_capital_commitments (created_by);
create index if not exists investor_capital_realizations_created_by_idx on public.investor_capital_realizations (created_by);
create index if not exists investor_capital_realizations_verified_by_idx on public.investor_capital_realizations (verified_by);
create index if not exists owner_fund_transfers_journal_id_idx on public.owner_fund_transfers (journal_id);
create index if not exists owner_fund_transfers_owner_bank_account_id_idx on public.owner_fund_transfers (owner_bank_account_id);
create index if not exists supplier_return_items_source_receipt_id_idx on public.supplier_return_items (source_receipt_id);
create index if not exists supplier_returns_created_by_idx on public.supplier_returns (created_by);
create index if not exists supplier_returns_refund_account_code_idx on public.supplier_returns (refund_account_code);
create index if not exists supplier_returns_refund_journal_id_idx on public.supplier_returns (refund_journal_id);
create index if not exists supplier_returns_return_journal_id_idx on public.supplier_returns (return_journal_id);
