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
- Cash, Transfer, and Paylater are all completed payment methods from ESA CELL's perspective. Paylater merchant disbursement is handled outside ESA CELL; no customer partial-payment, collection, or settlement workflow exists.
- Invoice payment status checks the total of all payment methods against the completed transaction total; Paylater is not treated as unpaid.

## Known logic blockers (not yet corrected)
1. The live `private.save_stock_input(jsonb)` function still permits zero-unit Product/Variant registration. The Stock Input UI now blocks this, but the database function must also reject it.
2. [RESOLVED 2026-12-23] `private.create_sales_transaction(jsonb)` now requires `status = 'AVAILABLE'` and `is_present = true`, with a final atomic presence recheck. Verified using a temporary absent-unit fixture; rejected sale created no transaction, changed no unit status, and wrote no SALE ledger entry. See `docs/POINT2_SALES_PRESENCE_TEST.md`.
3. [RESOLVED 2026-12-23] Account `1020` is now named `Piutang Merchant Paylater` (ASSET). Paylater is treated as a completed payment method like Transfer; merchant disbursement is outside ESA CELL. No customer collection or settlement workflow is implemented. See `docs/POINT3_PAYLATER_ACCOUNTING_TEST.md`.
4. [RESOLVED 2026-12-23] `private.edit_stock_balance_sku(...)` now requires an active profile and moves only AVAILABLE units with `is_present = true`. See `docs/POINT4_STOCK_BALANCE_SKU_CORRECTION_TEST.md`.
5. [RESOLVED 2026-12-23] `inventory_unit_audit_action_check` now permits `UNIT_DETAILS_UPDATED`, matching the action inserted by `private.edit_stock_balance_sku(...)`.
6. `private.edit_stock_balance_sku(...)` always inserts a new Variant, even when the specification is unchanged. The unique Product/specification index means a price-only/no-op edit can fail with a duplicate-key error. The function must separate specification correction from unit-cost-only correction.
7. Stock Input UI validates IMEI as 15 digits, but the live `private.save_stock_input(jsonb)` only validates identifier length. Database-side IMEI validation is still required.
8. Stock Opname and Accounting RPCs check active profiles, but module-specific `access_role` restrictions have not been defined. Do not invent role restrictions until the permission matrix is explicit.
9. `post_profit_withdrawal` does not reject a withdrawal date inside an already closed accounting period. Add the same closed-period guard used by operating expenses.
10. Document numbering is not isolated: Stock Opname consumes `sales_transaction_number_seq`, while accounting journals consume `sales_invoice_number_seq`. This creates interleaved number series for different document types; separate sequences should be considered during the next database-baseline migration.

## Database security correction — 2026-12-23
- Reconciled GitHub migration filenames to the exact 37 pre-existing migration versions recorded in the live database; subsequent security, Sales-presence, Paylater, and Stock Balance corrections bring the live ledger to 41 versions/files (verify current branch files before future migrations). The same migration name `stock_input_product_sku_master_without_stock` is recorded twice in Supabase and is represented by two versioned, idempotent migration files in GitHub.
- Added migration `20261222184824_secure_sensitive_rpc_invoker_wrappers.sql` and applied it to Supabase.
- Converted the nine exposed Stock Opname/Accounting/Inventory correction RPCs into `SECURITY INVOKER` public wrappers that delegate to private `SECURITY DEFINER` implementations.
- The private implementations require an authenticated user with an active `user_profiles` row. `set_stock_opname_count` was corrected to enforce the same active-profile check.
- Revoked direct `PUBLIC`/`anon` execution on the public wrappers; retained execution for `authenticated` and `service_role`. Private function execution is granted only to those application roles and the schema usage is explicit.
- Post-change verification: all nine public wrappers report `prosecdef=false`; all nine private implementations report `prosecdef=true` and contain active-profile checks. Supabase Security Advisor no longer reports the nine authenticated SECURITY DEFINER function warnings.
- Remaining security findings: Auth Leaked Password Protection is still disabled; `user_profiles` has RLS with no policy (intentional deny-by-default and not a client access defect).

## Point 2 — Sales physical-presence validation — 2026-12-23
- Applied migration `20261223073155_guard_sales_missing_inventory_units.sql` to Supabase and committed the matching migration file to GitHub.
- `private.create_sales_transaction(jsonb)` now rejects units that are AVAILABLE but `is_present=false`; the final update also requires `is_present=true` to protect the state transition.
- Executed a Supabase test using a temporary test Product, Variant, Receipt, and AVAILABLE-but-missing unit. The RPC rejected the sale with the expected error. Assertions confirmed no transaction/item row, no status change, and no SALE ledger row. Test fixtures were removed and verified absent.
- The public invoker wrapper and active-profile authorization remain unchanged. No extra Sales form or workflow stage was introduced.
- Limitation: the live inventory was empty before the test, so a successful sale of a present unit was not exercised. See `docs/POINT2_SALES_PRESENCE_TEST.md`.

## Point 4 — Stock Balance SKU correction — 2026-12-23
- Applied migration `20261223074056_guard_stock_balance_sku_correction.sql` and committed the matching migration to GitHub.
- `private.edit_stock_balance_sku(...)` now checks `user_profiles.is_active=true`; both its eligible count and row-locking loop filter `status='AVAILABLE' AND is_present=true`.
- Reconciled `inventory_unit_audit_action_check` to accept the already-used `UNIT_DETAILS_UPDATED` action so successful SKU corrections can write their audit rows.
- The public RPC remains SECURITY INVOKER; anon execute is denied and authenticated execute is retained.
- Supabase negative authentication test and active-profile authorization-path test passed. Live inventory was empty, so no real unit movement or missing-unit fixture test was performed. See `docs/POINT4_STOCK_BALANCE_SKU_CORRECTION_TEST.md`.

## Remaining security configuration
- Supabase Auth Leaked Password Protection remains disabled. The available Supabase connector has no Auth configuration write action, so this setting was not changed. Enable it in Supabase Dashboard under Authentication → Password Security.
- `public.user_profiles` has RLS enabled with no client policy. This is intentional deny-by-default; do not add a broad SELECT policy just to clear the informational advisor finding.

## Recent code corrections
- ESA CELL branding applied to application metadata, dashboard, login, setup, sidebar, and footer.
- Stock Input UI requires at least one physical unit for every item and only asks users for Product Name and Brand.
- IMEI camera normalization and client-side validation require exactly 15 numeric digits; SN length is validated.
- Stock Balance product identity display is limited to Name and Brand.
- Invoice list and detail treat Paylater as a completed payment method, equivalent to Transfer; status is based on the total allocated payment amount, not the payment method.
- Stock Balance SKU correction requires an active profile, only transfers physically present AVAILABLE units, and records the existing `UNIT_DETAILS_UPDATED` audit action under an aligned constraint.
- Accounting capital input is retained when posting fails.

## Verification status
- Database reset: completed and verified.
- GitHub migration baseline and security migration: committed to the working branch and aligned with the live Supabase migration ledger (40 versions/files).
- Database security RPC correction: applied and verified against PostgreSQL metadata and Supabase Security Advisor.
- Point 1 database security tests: completed; see `docs/POINT1_DATABASE_SECURITY_TEST.md`. The nine RPC authorization paths and anon/authenticated execute grants were verified in Supabase. This is not an end-to-end UI or full business-workflow test.
- Point 2 database validation: corrected, applied, and negative-path tested in Supabase; see `docs/POINT2_SALES_PRESENCE_TEST.md`.
- Point 3 Paylater classification: account 1020 renamed, invoice status logic corrected, and migration/report saved; see `docs/POINT3_PAYLATER_ACCOUNTING_TEST.md`. No merchant settlement or customer repayment feature was added.
- Point 4 Stock Balance correction: active-profile guard and physical-presence filter applied; audit action constraint reconciled. Authentication path verified; unit movement not exercised because live inventory was empty. See `docs/POINT4_STOCK_BALANCE_SKU_CORRECTION_TEST.md`.
- Remaining database logic blockers above (excluding resolved Points 2, 3, and 4, plus the audit-constraint dependency resolved with Point 4) remain open; UI validation does not replace database-side validation.

## Change control
- Supabase is the source of live database state.
- GitHub is the source of application implementation and migration files.
- Keep future schema changes represented by reviewed migration files whose version IDs match the live Supabase ledger.
- Do not create duplicate workflows or additional forms when one authoritative workflow already exists.
- Test business workflows through the application using an authenticated account after the database baseline is reconciled.
