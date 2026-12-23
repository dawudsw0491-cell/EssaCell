# ESA CELL ERP — Point 2 Sales Presence Validation Test

Date: 2026-12-23  
Supabase project ref: `vlxwlglohllpcsaxvllb`  
Repository: `dawudsw0491-cell/EssaCell`  
Branch: `feat/stock-input-camera-scanner-ram-rom-presets`

## Requirement

A physical unit can be sold only when both conditions are true:
- `inventory_units.status = 'AVAILABLE'`
- `inventory_units.is_present = true`

A unit marked physically missing by Stock Opname may still retain status AVAILABLE for stock-state semantics, but must not be eligible for sale.

## Correction applied

Migration: `20261223073155_guard_sales_missing_inventory_units.sql`

Updated `private.create_sales_transaction(jsonb)`:
1. Locks and reads the unit's `is_present` field during validation.
2. Rejects a unit where `is_present IS NOT TRUE` with an explicit physical-presence error.
3. Rechecks `is_present = true` in the final atomic status update, alongside `status = 'AVAILABLE'`.
4. Leaves the public `SECURITY INVOKER` wrapper and the existing active-profile guard unchanged.
5. Preserves the direct one-step Sales workflow; no additional form or transaction stage was introduced.

## Database test

A temporary test fixture was created directly in Supabase using an existing active profile:
- Test Product, Variant, and Stock Receipt.
- One inventory unit with `status = 'AVAILABLE'` and `is_present = false`.
- Attempted sale with a valid positive price and matching CASH payment.

Expected outcome: the RPC rejects the sale with:
`Unit <identifier> tidak ditemukan secara fisik dan tidak dapat dijual`.

Observed outcome: the test block completed without assertion failure, confirming the RPC returned the expected rejection. Follow-up assertions confirmed:
- No Sales Transaction / Sales Transaction Item was created for the test unit.
- Unit status remained `AVAILABLE`.
- No SALE ledger entry was created.
- Temporary test unit, receipt, variant, and product were removed.

Post-test verification:
- The live private function remains `SECURITY DEFINER` as the internal implementation behind the existing invoker wrapper.
- The deployed function definition contains both the validation guard and final update recheck.
- No test fixture rows remain.

## Limitations

The database was empty of inventory units before this test, so a positive sale of a physically present unit was not exercised. This test specifically verifies rejection of physically missing stock and atomic non-mutation. Full Sales UI testing is separate.

## Result

**PASS — missing physical units cannot be sold through the database Sales RPC.**
