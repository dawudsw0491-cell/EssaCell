# Project Status

Updated: 2026-12-22

## Verified starting state
- Supabase project: `essacell.group`
- Supabase project ref: `vlxwlglohllpcsaxvllb`
- Supabase status: `ACTIVE_HEALTHY`
- PostgreSQL: 17
- Public application tables: none
- Supabase migration history: none
- GitHub repository: `dawudsw0491-cell/EssaCell`
- Default branch: `main`

## Completed in foundation phase
- Next.js 16 App Router + TypeScript scaffold
- Responsive dashboard shell
- Supabase browser/server client utilities and proxy session refresh wiring
- Environment variable example
- Initial architecture and project status documents
- Vercel project and initial preview deployment request

## Current product requirement
- No standalone Master Product module.
- Stock Input is the only workflow for creating/selecting product and variants and receiving stock.
- Product -> multiple variants -> individually identified physical units.
- Each tracked physical unit requires a unique IMEI or serial number; SN is mandatory when no IMEI exists.
- Complete and posted units become stock ledger entries and are reflected in Stock Balance.

## Not yet implemented
- Authentication UI and role provisioning
- Application database schema and migrations
- Stock Input product/variant/unit workflow
- Stock ledger and Stock Balance projection
- Purchasing and returns posting
- Stock opname and reconciliation
- Sales, cash/bank, expenses
- Accounting and dekadal closing
- Notifications and audit trail
- Automated tests and verified deployment

## Change control
No application database schema should be changed until the initial domain model and authorization design are reviewed. Every approved schema change must be committed as a migration in this repository and verified against the Supabase project.
