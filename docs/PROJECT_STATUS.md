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

## Known logic blockers
1. [RESOLVED 2026-12-23] Stock Input database RPC rejects zero-unit items and requires an active profile. Each item must contain at least one physical unit.
2. [RESOLVED 2026-12-23] Sales rejects units that are not physically present and rechecks presence during the final stock transition. See `docs/POINT2_SALES_PRESENCE_TEST.md`.
3. [RESOLVED 2026-12-23] Paylater is a completed payment method equivalent to Transfer from ESA CELL's perspective; merchant disbursement remains external. Account 1020 is `Piutang Merchant Paylater`. See `docs/POINT3_PAYLATER_ACCOUNTING_TEST.md`.
4. [RESOLVED 2026-12-23] Stock Balance SKU correction requires an active profile, transfers only AVAILABLE + physically present units, and uses the aligned `UNIT_DETAILS_UPDATED` audit action. See `docs/POINT4_STOCK_BALANCE_SKU_CORRECTION_TEST.md`.
5. [RESOLVED 2026-12-23] SKU specification edits are separated from acquisition-cost-only edits. Unchanged specifications retain the same Variant/SKU; changed specifications reuse or create the target Variant. Only eligible units are changed, with audit records.
6. [RESOLVED 2026-12-23] Database Stock Input validates IMEI as exactly 15 numeric digits and SN as 3–100 characters.
7. [RESOLVED — USER CONFIRMED 2026-12-23] Stock Opname and Accounting have no special role-based access restrictions. All authenticated users with an active `user_profiles` row may access these modules. Do not add `access_role` gates. Public RPC wrappers deny `anon` and grant `authenticated`; private implementations retain the active-profile check.
8. [RESOLVED 2026-12-23] Profit withdrawal now rejects dates inside an already closed accounting period.
9. [RESOLVED 2026-12-23] Sales transactions, optional invoices, accounting journals, and Stock Opname now use independent number sequences. Existing document suffixes initialize the dedicated sequences to avoid reusing existing numbers.

## Database security correction — 2026-12-23
- Reconciled GitHub migration filenames to the exact 37 pre-existing migration versions recorded in the live database; subsequent security, Sales-presence, Paylater, Stock Balance, and Point 5–10 corrections bring the live ledger to 43 versions/files, verified against the working branch. The same migration name `stock_input_product_sku_master_without_stock` is recorded twice in Supabase and is represented by two versioned, idempotent migration files in GitHub.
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
- IMEI camera normalization and client-side validation require exactly 15 numeric digits; the database RPC now independently enforces exactly 15 digits for IMEI and 3–100 characters for SN.
- Stock Balance product identity display is limited to Name and Brand.
- Invoice list and detail treat Paylater as a completed payment method, equivalent to Transfer; status is based on the total allocated payment amount, not the payment method.
- Stock Balance SKU correction requires an active profile, only transfers physically present AVAILABLE units, preserves SOLD/missing units, and separates specification changes from cost-only changes. Audit records use the correct old/new Variant metadata.
- Accounting capital input is retained when posting fails. Profit withdrawals cannot be backdated into a closed accounting period. Journal, invoice, sales, and Stock Opname numbering are isolated.

## Verification status
- Database reset: completed and verified.
- GitHub migration baseline and all subsequent corrections: 43 GitHub migration files aligned with 43 live Supabase migration versions.
- Database security RPC correction: applied and verified against PostgreSQL metadata and Supabase Security Advisor.
- Point 1 database security tests: completed; see `docs/POINT1_DATABASE_SECURITY_TEST.md`. The nine RPC authorization paths and anon/authenticated execute grants were verified in Supabase. This is not an end-to-end UI or full business-workflow test.
- Point 2 database validation: corrected, applied, and negative-path tested in Supabase; see `docs/POINT2_SALES_PRESENCE_TEST.md`.
- Point 3 Paylater classification: account 1020 renamed, invoice status logic corrected, and migration/report saved; see `docs/POINT3_PAYLATER_ACCOUNTING_TEST.md`. No merchant settlement or customer repayment feature was added.
- Point 4 Stock Balance correction: active-profile guard and physical-presence filter applied; audit action constraint reconciled. Authentication path verified; unit movement not exercised because live inventory was empty. See `docs/POINT4_STOCK_BALANCE_SKU_CORRECTION_TEST.md`.
- Points 5–10: SKU edit semantics, Stock Input unit/IMEI guards, closed-period withdrawal guard, and independent document sequences applied and regression-tested. See `docs/POINT5_TO_POINT10_LOGIC_REMEDIATION_TEST.md`.
- Point 8 policy confirmed by user: no special role restrictions for Stock Opname and Accounting; all authenticated users with an active profile may access them. Existing `authenticated` grants and active-profile checks are retained.
- No browser-driven UI acceptance test or Next.js build was run in this database remediation pass; application-level acceptance testing remains separate.

## Change control
- Supabase is the source of live database state.
- GitHub is the source of application implementation and migration files.
- Keep future schema changes represented by reviewed migration files whose version IDs match the live Supabase ledger.
- Do not create duplicate workflows or additional forms when one authoritative workflow already exists.
- Test business workflows through the application using an authenticated account after the database baseline is reconciled.
