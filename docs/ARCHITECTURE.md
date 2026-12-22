# ESA CELL ERP — Architecture Baseline

## Application stack
- Next.js 16 App Router + TypeScript
- Supabase PostgreSQL, Auth, Row Level Security, Realtime
- Vercel is a deployment target; do not deploy as part of a code/database audit unless explicitly requested.

## Active application scope
- Dashboard
- Stock Input
- Stock Balance
- Stock Opname
- Sales, Sales History, and optional Sales Invoices
- Accounting

Purchasing and Returns are not active routes in the current branch. The repository contains a Purchasing removal migration. No workflow should be described as implemented unless the corresponding UI route, database behavior, and application-flow test exist.

## Product and inventory model
There is no standalone Master Product module or separate Product registration workflow. Stock Input is the single operational entry point for Product/Variant selection or creation and physical stock intake.

Data hierarchy:
```text
Product (Name + Brand)
  └── Variant (technical attributes + SKU)
        └── Physical Unit (unique IMEI or Serial Number)
              └── Stock Ledger movements
```

### Stock Input rules
1. User may select an existing Product or create a new Product inline in Stock Input.
2. Product identity input is Name + Brand. Category and condition are not separate user inputs in this workflow.
3. User may select an existing Variant or create a new Variant inline in the same Stock Input transaction.
4. A Product may have multiple Variants; SKU identifies the Variant, not a physical unit.
5. Every item in a Stock Input receipt must contain at least one physical unit.
6. Every physical unit must have one unique identifier: a 15-digit numeric IMEI or a Serial Number when no IMEI exists.
7. Quantity and unit identities must reconcile: the number of valid unique identifiers must equal the received quantity.
8. Product/Variant identity data is reusable for later receipts; creating another receipt must not create duplicate Product or Variant identities.
9. A fully validated and posted unit becomes inventory and is included in Stock Balance.

### Inventory invariants
1. IMEI/Serial identifiers are unique across physical unit records.
2. Stock Input creates inventory units and positive Stock Ledger movements atomically.
3. Sales changes an AVAILABLE, physically present unit to SOLD and records a negative Stock Ledger movement atomically.
4. Stock Balance is derived from physical unit state and Stock Ledger; it is not manually edited and does not hold an independent stock quantity.
5. Stock Opname snapshots AVAILABLE, physically present units, records physical counts, and posts missing-unit adjustments after approval.
6. Status and physical presence are separate attributes. AVAILABLE with `is_present = false` is not sellable stock.
7. SKU corrections preserve historical sales and receipt snapshots; only eligible present units may move to a corrected Variant.

## Sales rules
1. Sales is a direct transaction flow; one validation action completes the transaction.
2. There is no Delivery Order and no separate posting stage.
3. Invoice is optional and is created only when needed.
4. Payment methods are Cash/Tunai, Transfer, and Paylater.
5. Multiple payment methods may split one transaction; each method is recorded once per transaction.
6. A Paylater allocation is outstanding receivable, not settled cash. Invoice status must reflect the Paylater balance.
7. Revenue and HPP journal entries are created from the completed transaction and its payment allocation.

## Stock Opname
1. A session captures a frozen snapshot of eligible AVAILABLE units.
2. Each snapshot line is matched against a physical unit and its IMEI/Serial Number.
3. A DRAFT session is counted, approved, then posted.
4. Missing units are marked physically absent and recorded as Stock Ledger adjustments; they are not deleted.
5. Posting must reject stale snapshots when inventory has changed since the snapshot.

## Accounting
1. Every posted journal must balance: total debit equals total credit.
2. Journal lines retain source document references.
3. Posted journals are immutable; corrections use reversing entries.
4. Operating expenses, closebooks, and profit withdrawals must respect closed accounting periods.
5. Profit withdrawal is limited to net profit from closed periods, less prior withdrawals.
6. Dashboard and accounting totals derive from posted sales, inventory, and accounting records.

## Security
- RLS is enabled on exposed application tables.
- Authorization must use trusted claims or database-backed roles, not user-editable user metadata.
- No service-role or secret key may be exposed in browser code.
- Mutations use database functions and must verify authentication, active profile, and the required role.
- Role ID login is an authentication identifier; access-role authorization must be enforced separately on protected operations.

## Current audit blockers
See `docs/PROJECT_STATUS.md` for the live Supabase migration-history mismatch and the remaining database-side validation and authorization gaps. Do not replay or apply migrations until the live schema and repository migration files are reconciled.
