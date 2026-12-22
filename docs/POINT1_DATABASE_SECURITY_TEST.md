# ESA CELL ERP — Point 1 Database Security Test

Date: 2026-12-23  
Project ref: `vlxwlglohllpcsaxvllb`  
Repository: `dawudsw0491-cell/EssaCell`  
Branch: `feat/stock-input-camera-scanner-ram-rom-presets`

## Scope

Database-side verification of the Point 1 security correction. Tests were executed against the live Supabase PostgreSQL database. No business transaction, stock, accounting, or user-profile rows were created or modified.

## Results

| Test | Result | Evidence |
|---|---|---|
| Public RPC wrapper security mode | PASS | All 9 public wrappers report `prosecdef = false` (`SECURITY INVOKER`). |
| Internal implementation security mode | PASS | All 9 private implementations report `prosecdef = true`; each contains an active-profile check. |
| Anonymous execute privileges | PASS | `has_function_privilege('anon', ...)` returned false for all 9 public RPCs. |
| Authenticated execute privileges | PASS | `has_function_privilege('authenticated', ...)` returned true for all 9 public RPCs. |
| No-auth RPC execution | PASS | Invoking each of the 9 public RPCs without a JWT subject was denied with the active-account guard. |
| Active-profile authorization path | PASS | A test transaction supplied the existing active profile UUID through the Postgres JWT-subject setting. `set_stock_opname_count` passed the profile guard and stopped at the expected later validation: “Baris opname tidak ditemukan atau sesi sudah ditutup”. |
| Migration ledger | PASS | Supabase contains 38 migration versions, including `20261222184824` security migration. The matching 38 versioned migration files are present in the working GitHub branch per baseline reconciliation. |
| Security Advisor | PARTIAL | The nine exposed SECURITY DEFINER RPC warnings are gone. Two findings remain, described below. |

### RPCs tested

- `approve_stock_opname`
- `close_accounting_period`
- `create_stock_opname`
- `mark_inventory_unit_missing`
- `post_opening_capital`
- `post_operating_expense`
- `post_profit_withdrawal`
- `post_stock_opname`
- `set_stock_opname_count`

### Remaining findings

1. **Auth Leaked Password Protection — WARNING.** Still disabled in Supabase Auth. This is an Auth dashboard configuration, not a database migration. It was not changed because the available connector does not expose an Auth configuration write operation. Enable it in Supabase Dashboard under Authentication → Password Security.
2. **`public.user_profiles` RLS with no policy — INFO.** This remains deny-by-default intentionally. Do not add a broad client SELECT policy solely to remove this informational finding.

## Test limitations

- The active-profile check was tested by setting the database JWT subject to the existing active profile within a test transaction. This verifies the database authorization branch, but is not an end-to-end sign-in using the application login form.
- There is currently one active profile and no inactive profile in the database. The inactive-profile branch could not be exercised without creating a dedicated inactive test account.
- This report covers Point 1 database security only. It does not certify Stock Input, Stock Balance, Stock Opname, Sales, Invoice, or Accounting business workflows.

## Data safety

All test RPC calls used invalid/nonexistent identifiers and were rejected before any business mutation. No persistent business data was inserted, updated, or deleted.

## Follow-up

- Enable leaked password protection in Supabase Auth settings.
- Add a dedicated inactive test profile only when an account lifecycle test is required.
- Keep the remaining business-logic blockers documented in `docs/PROJECT_STATUS.md`; do not mark the whole application as tested based on these security checks.
