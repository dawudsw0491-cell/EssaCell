-- Accounting and Stock Opname records are written only through validated RPCs.
revoke insert,update,delete on public.stock_opname_sessions,public.stock_opname_lines from authenticated;
grant select on public.stock_opname_sessions,public.stock_opname_lines to authenticated;
revoke insert,update,delete on public.accounting_accounts,public.accounting_journals,public.accounting_journal_lines,public.accounting_expenses,public.accounting_closebooks,public.accounting_profit_withdrawals from authenticated;
grant select on public.accounting_accounts,public.accounting_journals,public.accounting_journal_lines,public.accounting_expenses,public.accounting_closebooks,public.accounting_profit_withdrawals to authenticated;