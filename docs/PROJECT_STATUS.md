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

## Implemented in Stock Input foundation
- Product and variant creation/selection within Stock Input (no separate Master Product menu)
- Per-unit IMEI/SN and acquisition value capture
- Receipt draft creation and atomic posting function
- Individual inventory unit records and append-only Stock Ledger
- Derived Stock Balance view
- Camera barcode scan attempt using browser BarcodeDetector, with manual/scanner fallback
- Supabase RLS enabled on all application tables; security advisor returned no findings after hardening

## Verification notes
- Supabase schema and migration history verified; all application tables currently contain zero business rows.
- Stock Balance view query and posting RPC presence verified.
- Posting transaction has not yet been end-to-end tested with a real authenticated account because no ESA CELL auth user has been provisioned.
- Performance advisor reports were checked; foreign-key indexes added in the latest migration. Unused-index notices are expected before real workloads.

## Not yet implemented
- Role ID login UI and Edge Function authentication bridge (admin user provisioning still pending)
- Role ID profile schema (applied; initial user provisioning pending)


- Purchasing and returns posting
- Stock opname and reconciliation
- Sales, cash/bank, expenses
- Accounting and dekadal closing
- Notifications and audit trail
- Automated tests and verified deployment

## Change control
No application database schema should be changed until the initial domain model and authorization design are reviewed. Every approved schema change must be committed as a migration in this repository and verified against the Supabase project.

## Authentication and navigation update
- Login is a standalone page without the ERP sidebar.
- ERP pages use one persistent sidebar in the root application shell.
- Login form accepts Role ID + password only; no email field or public signup.
- Role ID is unique and mandatory in `user_profiles`; access role is stored separately.
- Supabase Edge Function `role-login` is active and resolves Role ID to the internal Supabase Auth identity.
- Initial Super Admin account and role-based user provisioning UI are still pending.
