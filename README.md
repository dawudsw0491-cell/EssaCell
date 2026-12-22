# ESA CELL ERP

Integrated point-of-sale and inventory application for electronics retail operations.

## Technology baseline
- Next.js 16 App Router
- TypeScript
- Supabase PostgreSQL, Auth, RLS and Realtime
- Vercel deployment target (deployment is not part of the current audit changes)

## Source-of-truth responsibilities
- Supabase project `essacell.group` is the source of live application data and database behavior.
- GitHub is the source of application implementation, SQL migrations, and technical documentation.
- Database changes must be represented by reviewed SQL migrations in `supabase/migrations`.
- Never maintain a second inventory balance source. Stock Balance is derived from physical unit state and Stock Ledger.

## Product and inventory model
- Product identity consists of Name + Brand.
- A Product can have multiple Variants; each Variant owns its SKU and technical attributes.
- Each tracked physical unit must have one unique IMEI or serial number. IMEI is 15 numeric digits; SN is mandatory when no IMEI exists.
- Stock Input is the single workflow for Product/Variant selection or creation and physical stock intake. Every item must include at least one physical unit.
- Stock Input, Sales, and Stock Opname converge on the same inventory unit records and Stock Ledger.
- Posted inventory and accounting transactions are corrected by traceable reversal/adjustment entries, not silent overwrites.

## Sales rules
- Sales is a direct transaction flow. It completes in one validation action.
- There is no Delivery Order and no separate posting step.
- Invoice is optional and is created only when needed.
- Payment methods are Cash/Tunai, Transfer, and Paylater. Multiple methods may split one transaction.
- Paylater allocation remains an outstanding receivable until settled; it must not be displayed as fully paid.

## Active application routes in this branch
- Dashboard
- Stock Input
- Stock Balance
- Stock Opname
- Sales, Sales History, and optional Sales Invoices
- Accounting

Purchasing and Returns routes are not present in the current branch tree. Purchasing migration files include a removal migration. Do not treat these as active application modules until their routes and database workflows are implemented and verified.

## Inventory invariants
1. IMEI/serial identifiers are unique across physical unit records.
2. Stock Input creates inventory units and corresponding positive Stock Ledger movements.
3. Sales changes an AVAILABLE physical unit to SOLD and records a negative Stock Ledger movement atomically.
4. Stock Balance is a derived view; it is not an independently editable quantity.
5. Stock Opname snapshots AVAILABLE units, records physical counts, and posts missing-unit adjustments after approval.
6. The active inventory statuses in this branch are AVAILABLE and SOLD; physical presence is tracked separately.

## Accounting invariants
1. Every posted journal must balance: total debit equals total credit.
2. Journal lines retain source document references.
3. Posted journals are immutable; corrections use reversing entries.
4. Dashboard totals derive from posted sales, inventory, and accounting records.
5. Net profit is not calculated from omzet alone.

## Development status
The application routes and initial business workflows are present in the working branch. The live database has been reset for fresh application-flow testing while preserving the login account, user profile/role, and system chart of accounts. See `docs/PROJECT_STATUS.md` for the verified reset and current audit blockers.

## Local setup
1. Use Node.js 22 or newer.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key.
4. Run `npm run dev`.

Do not commit secrets or `.env.local`.
