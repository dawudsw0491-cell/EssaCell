# Point 3 — Paylater merchant receivable

Date: 2026-12-23
Branch: `feat/stock-input-camera-scanner-ram-rom-presets`

## Final business rule

Paylater is a completed payment method, equivalent to bank transfer from ESA CELL's point of view. The customer-facing transaction is completed immediately. The merchant handles fund disbursement outside ESA CELL.

ESA CELL does not manage customer installments, partial payments, settlement sessions, or a separate Paylater collection workflow.

## Database correction

- Applied migration `20261223073756_rename_paylater_asset_to_merchant_receivable.sql`.
- Account `1020` renamed from `Penerimaan Paylater` to `Piutang Merchant Paylater`.
- Account remains type `ASSET` and code `1020`.
- No journal rows, balances, historical transactions, or sales payment allocations were modified.
- Sales accounting continues to debit account 1020 for PAYLATER allocations; revenue is credited once to account 4000.
- No merchant settlement or customer repayment RPC/table/form was added.

## Application correction

- Invoice list and invoice detail no longer interpret PAYLATER as unpaid or partially paid.
- Invoice payment status is derived from the sum of all payment methods against the transaction total.
- PAYLATER remains visible as a payment method label in invoice details and sales history.
- No new workflow or form was introduced.

## Supabase verification

- Before change, account 1020 was `Penerimaan Paylater`, type `ASSET`.
- After change, account 1020 is `Piutang Merchant Paylater`, type `ASSET`.
- Migration ledger contains version `20261223073756`.
- The account update was constrained by code, prior name, and account type. It preserved historical accounting journal lines.

## Scope and limitations

This was a focused account-label and invoice-status correction. No end-to-end browser/UI test or new Paylater merchant disbursement reconciliation was performed. Merchant disbursement occurs outside ESA CELL by requirement.
