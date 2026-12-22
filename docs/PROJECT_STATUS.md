# ESA CELL ERP — Project Status

Updated: 2026-12-23

## Active environment
- Supabase project: `essacell.group`
- Supabase project ref: `vlxwlglohllpcsaxvllb`
- Database: PostgreSQL 17.12
- Status: `ACTIVE_HEALTHY`
- GitHub repository: `dawudsw0491-cell/EssaCell`
- Working branch: `feat/stock-input-camera-scanner-ram-rom-presets`

## Verified database reset
- 18 operational tables were truncated and verified at zero rows.
- Business numbering sequences for invoices, sales transactions, and SKU generation were reset so the next generated numbers restart at 1.
- The single `auth.users` login account was preserved.
- The single `public.user_profiles` profile and its `SUPER_ADMIN` role were preserved.
- 10 system `accounting_accounts` records were preserved.
- No application schema, authentication function, or role definition was dropped.

## Implemented application routes in the working branch
- Dashboard
- Stock Input — product/variant selection or creation, per-unit IMEI/SN, and receipt posting.
- Stock Balance — derived per-SKU balance, unit detail, and authorized unit correction.
- Stock Opname — snapshot, physical count, approval, and posting.
- Sales — direct one-step completed sale, payment allocation, and sales history.
- Sales Invoices — optional invoice creation and print/PDF.
- Accounting — opening capital, expenses, journals, period close, and profit withdrawal.

There are no Purchasing or Returns application routes in the current branch tree. Purchasing migrations include a removal migration. Do not report these modules as implemented in this branch without new repository evidence.

## Current product and sales rules
- Product identity is Name + Brand.
- Product variants own SKU and technical attributes.
- Each physical unit requires IMEI or serial number.
- Every Stock Input item must contain at least one physical unit; master-only Product/SKU registration is not an allowed workflow.
- Stock Balance is derived from physical unit state and Stock Ledger; it is not a manual balance entry.
- Sales completes directly in one transaction validation step; there is no Delivery Order or separate posting stage.
- Invoice is optional and created only when requested.
- Payment methods are Cash, Transfer, and Paylater. Multiple payment methods may split one transaction.
- Invoice payment status is derived from Paylater allocation; a Paylater balance is not displayed as fully paid.

## Known reconciliation and logic blockers
1. Supabase migration history contains 37 versions; the GitHub branch contains 36 migration files. The version lists do not match. Do not replay migrations, reset the migration ledger, or apply further schema changes until the live schema and repository migrations are reconciled.
2. The live `private.save_stock_input(jsonb)` function still permits zero-unit Product/Variant registration. The Stock Input UI now blocks this, but the database function must be hardened after migration-baseline reconciliation.
3. The live `private.create_sales_transaction(jsonb)` function checks `status = 'AVAILABLE'` but does not require `is_present = true`. A unit marked missing by Stock Opname remains AVAILABLE with `is_present = false`; server-side sale validation must reject it.
4. Accounting account `1020` is named `Penerimaan Paylater` although it is an asset used for Paylater allocation. Its accounting label and settlement treatment require review.
5. `private.edit_stock_balance_sku(...)` checks only that `auth.uid()` exists, does not verify an active profile, and moves all AVAILABLE units including units with `is_present = false`.
6. The live `inventory_unit_audit_action_check` allows `IDENTIFIER_UPDATED`, `UNIT_VOIDED`, and `UNIT_MARKED_MISSING`, but `private.edit_stock_balance_sku(...)` inserts `UNIT_DETAILS_UPDATED`. SKU correction will fail when it tries to write the audit row. The constraint and function must be reconciled.
7. `private.edit_stock_balance_sku(...)` always inserts a new Variant, even when the specification is unchanged. The unique Product/specification index means a price-only/no-op edit can fail with a duplicate-key error. The function must separate specification correction from unit-cost-only correction.
8. Stock Input UI validates IMEI as 15 digits, but the live `private.save_stock_input(jsonb)` only validates identifier length. Database-side IMEI validation is still required.
9. Stock Opname and Accounting RPCs generally check active profile but do not enforce specific `access_role` values. Confirm whether module-level role restrictions are required before changing authorization.
10. `post_profit_withdrawal` does not reject a withdrawal date inside an already closed accounting period. Add the same closed-period guard used by operating expenses.
11. Document numbering is not isolated: Stock Opname consumes `sales_transaction_number_seq`, while accounting journals consume `sales_invoice_number_seq`. This creates interleaved number series for different document types; separate sequences should be considered during the next database-baseline migration.
12. Supabase security checks report Leaked Password Protection disabled and 9 SECURITY DEFINER RPCs executable by authenticated users. These RPCs are expected to be exposed for application workflows, but each must enforce the intended active-profile and role checks; the current role-specific enforcement is incomplete.

## Recent code corrections
- ESA CELL branding applied to application metadata, dashboard, login, setup, sidebar, and footer.
- Stock Input UI requires at least one physical unit for every item and only asks users for Product Name and Brand.
- IMEI camera normalization and client-side validation require exactly 15 numeric digits; SN length is validated.
- Stock Balance product identity display is limited to Name and Brand.
- Invoice list and detail derive unpaid/partially-paid state from Paylater allocation.
- Accounting capital input is retained when posting fails.

## Verification status
- Database reset: completed and verified.
- GitHub source updates: committed to the working branch.
- Local Next.js build, end-to-end authenticated workflow tests, and deployment preview: not run in this session.
- Database logic blockers above remain open; UI validation does not replace database-side validation.

## Change control
- Supabase is the source of live database state.
- GitHub is the source of application implementation and migration files.
- Do not apply or replay migrations while the migration history and repository file set diverge.
- Do not create duplicate workflows or additional forms when one authoritative workflow already exists.
- Test business workflows through the application using an authenticated account after the database baseline is reconciled.
