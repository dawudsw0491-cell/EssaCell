# ESA CELL ERP — Architecture Baseline

## Application stack
- Next.js 16 App Router + TypeScript
- Supabase PostgreSQL, Auth, Row Level Security, Realtime, Storage
- Vercel hosting

## Product and inventory model
There is no standalone Master Product module or separate Master Product workflow. Stock Input is the single operational entry point for product registration and stock intake.

Data hierarchy:
```text
Product
  └── Variant (one product may have multiple variants; each variant has its own SKU)
        └── Physical Unit (one IMEI or serial number per tracked unit)
              └── Stock Ledger movements
```

### Stock Input rules
1. User may select an existing product or create a new product inline in Stock Input.
2. User may select an existing variant or create a new variant inline in Stock Input.
3. A product may have multiple variants; SKU identifies the variant, not a physical unit.
4. Every tracked unit must have exactly one unique physical identifier: IMEI or serial number.
5. If an electronic device has no IMEI, serial number is mandatory. Tracked units cannot be posted without either identifier.
6. Quantity and unit identities must reconcile: for individually tracked goods, the number of valid unique identifiers must equal the received quantity.
7. Product/variant identity data is reusable for later receipts; creating another receipt must not create duplicate products or variants.
8. Stock Input is a posted receipt workflow, not a separate product catalog workflow. A fully validated and posted unit becomes inventory and is included in Stock Balance.
9. Stock Balance reads posted ledger movements; it is not manually edited and does not hold an independent stock quantity.

## Core domain boundaries
- Stock Input: inline product/variant registration, unit identity, acquisition cost, and stock intake.
- Inventory: physical units, IMEI/serial identities, stock ledger, derived stock balance.
- Procurement: supplier purchases and goods receipt.
- Returns: returned units are posted directly as Available inventory; no quarantine or QC state.
- Sales: order, delivery/hand-over, payment, revenue and COGS.
- Stock Opname: frozen count snapshot, physical count records, discrepancy review, approved adjustment.
- Finance: cash/bank, expenses, balanced journals, general ledger, dekadal period close.
- Platform: auth, roles/permissions, notifications, audit trail.

## Inventory invariants
1. IMEI/serial identifiers are unique across physical unit records; duplicate active identities are rejected.
2. All stock-affecting documents post movements to one append-only stock ledger.
3. Stock balance is a derived projection of posted movements, not an independently editable quantity.
4. Return posting immediately creates an Available stock movement.
5. Return acquisition value and inventory capitalization value are separate fields.
6. Posted movements are corrected by reversal/adjustment documents with audit references.

## Accounting invariants
1. Every posted journal balances: total debit equals total credit.
2. Journal lines retain source document references.
3. Posted journals are immutable; corrections use reversing entries.
4. Dashboard totals derive from posted ledgers and accounting records.
5. Net profit is not calculated from omzet alone.

## Period closing
Target dekadal periods: day 1–10, day 11–20, and day 21 through month-end. Reopening, reserves, distribution rules, and close approvals require explicit business policy before implementation.

## Security
- RLS on every exposed application table.
- Authorization must use trusted claims or database-backed roles, not user-editable user metadata.
- No service-role or secret key in browser code.
- Every mutation is authorized server-side and/or by database policy.
