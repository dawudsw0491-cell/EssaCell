# ESA CELL — Point 5–10 Logic Remediation Test

Tanggal: 2026-12-23  
Branch: `feat/stock-input-camera-scanner-ram-rom-presets`  
Supabase project: `vlxwlglohllpcsaxvllb`

## Scope and outcome

| Point | Finding | Outcome |
|---|---|---|
| 5 | SKU correction always created a new Variant, even for price-only edits | Fixed. Unchanged specifications retain the same SKU; changed specifications reuse/create the target SKU. Only AVAILABLE + physically present units are changed. SOLD and absent units are preserved. |
| 6 | Database Stock Input accepted zero-unit master-only items | Fixed. Every item must contain at least one physical unit. Active profile is required. |
| 7 | Database accepted IMEI by length only | Fixed. IMEI requires exactly 15 numeric digits; SN remains 3–100 characters. |
| 8 | Role-based access for Stock Opname and Accounting | Resolved by user clarification: no special role restriction; all authenticated users with an active profile can access. Existing authenticated grants and active-profile checks remain; no `access_role` gate is added. |
| 9 | Profit withdrawal could be backdated into a closed period | Fixed. Withdrawal date is checked against closed accounting periods before journal/withdrawal writes. |
| 10 | Sales, invoice, journal, and Stock Opname number series were mixed | Fixed. Dedicated sequences now exist for Sales transaction, invoice, accounting journal, and Stock Opname. Existing suffix maxima initialize the new sequences to avoid reusing existing numbers. |

## Point 5 regression test

Executed in a rollback-only Supabase transaction using temporary Product, Variant, receipt, and three physical-unit fixtures. Assertions passed:
- Price-only correction did not create another Variant and retained the original SKU.
- Only the AVAILABLE + present unit received the new acquisition cost.
- A specification correction moved only the eligible unit to the target SKU.
- SOLD and `is_present=false` units remained on the original SKU and retained their costs.
- A no-op correction did not create another Variant or generate a movement.
- Audit records were written for actual unit changes.
- All temporary fixtures were rolled back; live `inventory_units` count remains zero.

## Point 6 and 7 database validation

Executed rollback-only negative-path tests:
- Zero-unit Stock Input item was rejected with the expected physical-unit requirement.
- A 14-digit IMEI was rejected with the exact-15-digit validation.
- The active profile guard is present in the database function.
- No test fixture was retained.

## Point 9 validation

Executed a rollback-only negative-path test with a temporary closed-period fixture and an active profile. A withdrawal dated inside that closed period was rejected with the expected message before journal/withdrawal creation. The temporary closebook row was rolled back; no journal or withdrawal was retained.

## Point 10 verification

Live function references were inspected after migration:
- Sales transaction creation → `sales_transaction_number_seq`.
- Optional invoice creation → `sales_invoice_number_seq`.
- Accounting journal functions → `accounting_journal_number_seq`.
- Stock Opname creation → `stock_opname_number_seq`.

All four sequences were initialized from existing document suffixes. Existing documents were not rewritten.

## Remaining constraints and limitations

1. Point 8 policy is confirmed: no special role-based restriction for Stock Opname or Accounting. All authenticated users with an active profile can access; `anon` remains denied.
2. Supabase Security Advisor still reports:
   - `public.user_profiles` RLS enabled without client policies (intentional deny-by-default).
   - Auth Leaked Password Protection disabled (must be enabled in Supabase Dashboard → Authentication → Password Security).
3. No browser-driven UI workflow or Next.js build was executed in this environment. These are database regression tests, not an end-to-end application acceptance test.
4. No Vercel deployment was made.

## Migration ledger

- `20261223074451_guard_sku_stock_input_accounting_and_numbering`
- `20261223074511_fix_stock_balance_sku_audit_variant_fields`

Both migrations were applied to the live Supabase project. The two GitHub migration files represent the same applied version IDs and database changes.
