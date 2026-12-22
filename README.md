# ESA CELL ERP

Integrated ERP for electronics retail operations.

## Technology baseline
- Next.js 16 App Router
- TypeScript
- Supabase PostgreSQL, Auth, RLS and Realtime
- Vercel deployment

## Repository responsibilities
- GitHub is the source of application code, SQL migrations, and technical documentation.
- Supabase project `essacell.group` is the source of live application data.
- Database changes must be represented by reviewed SQL migrations in `supabase/migrations`.
- Never maintain a second inventory balance source. Stock Balance is derived from the stock ledger.

## Business invariants
- Stock Input replaces a standalone Master Product module. Product and variant identities are created or selected inline in Stock Input.
- One product can have multiple variants; each variant has its own SKU.
- Each tracked physical unit must have a unique IMEI or serial number. If a device has no IMEI, its serial number is mandatory.
- Stock Input is the product/variant registration and stock intake workflow. A posted complete unit becomes inventory and is reflected in Stock Balance.
- Stock Input, Purchasing, Returns, Sales, and Stock Opname converge on one inventory ledger.
- Posted inventory and accounting transactions are corrected by traceable reversal/adjustment entries, not silent overwrites.
- Returns posted into stock become Available immediately. There is no quarantine or QC stage in the return workflow.
- Return acquisition value and inventory capitalization value are stored separately; accounting treatment of differences must be configured before posting.
- Accounting uses balanced double-entry journals.
- Dekadal closing periods are 1–10, 11–20, and 21–month-end, subject to final approval of closing policy.

## Modules
Dashboard, Stock Input (product + variant + unit identity + stock intake), Stock Balance, Purchasing, Returns, Stock Opname, Sales, Expenses/Cash, Accounting, Period Closing, Notifications, and Audit Trail.

## Development status
Foundation phase. No application schema or production transactions have been created yet. See `docs/PROJECT_STATUS.md` and `docs/ARCHITECTURE.md`.

## Local setup
1. Use Node.js 22 or newer.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local` and fill in the Supabase project URL and publishable key.
4. Run `npm run dev`.

Do not commit secrets or `.env.local`.
