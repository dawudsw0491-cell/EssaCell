# EssaCell ERP — Architecture Baseline

## Application stack
- Next.js 16 App Router + TypeScript
- Supabase PostgreSQL, Auth, Row Level Security, Realtime, Storage
- Vercel hosting after explicit deployment stage

## Core domain boundaries
- Master Data: products, brands, categories, variants, SKUs, counterparties.
- Inventory: physical units, IMEI/serial identities, stock ledger, derived stock balance.
- Procurement: supplier purchases and goods receipt.
- Returns: returned units are posted directly as Available inventory; no quarantine or QC state.
- Sales: order, delivery/hand-over, payment, revenue and COGS.
- Stock Opname: frozen count snapshot, physical count records, discrepancy review, approved adjustment.
- Finance: cash/bank, expenses, balanced journals, general ledger, dekadal period close.
- Platform: auth, roles/permissions, notifications, audit trail.

## Inventory invariants
1. A physical unit is uniquely identified by IMEI/serial when tracked.
2. SKU identifies a product variant, not a physical unit.
3. All stock-affecting documents post movements to one append-only stock ledger.
4. Stock balance is a derived projection of posted movements, not an independently editable quantity.
5. Return posting immediately creates an Available stock movement.
6. Return acquisition value and inventory capitalization value are separate fields.
7. Posted movements are corrected by reversal/adjustment documents with audit references.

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
