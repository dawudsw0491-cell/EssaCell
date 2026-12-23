# Point 4 — Stock Balance SKU correction guard

Date: 2026-12-23
Branch: `feat/stock-input-camera-scanner-ram-rom-presets`

## Audit findings

- The private correction function previously required only a non-null `auth.uid()`; it did not require an active `user_profiles` row.
- It selected every `AVAILABLE` unit, including physically missing units where `is_present=false`.
- The function inserted audit action `UNIT_DETAILS_UPDATED`, but the audit constraint rejected that action. This would make a correction fail when it reached the audit insert.
- The public RPC was already a `SECURITY INVOKER` wrapper and remains so.

## Applied correction

- Applied migration `20261223074056_guard_stock_balance_sku_correction.sql`.
- Private implementation now requires an authenticated user with an active profile.
- Both the eligible-unit count and locked unit loop require `status='AVAILABLE' AND is_present=true`.
- Physically missing AVAILABLE units remain on the original SKU and their acquisition cost is not changed by this correction.
- Audit constraint now accepts `UNIT_DETAILS_UPDATED`, matching the action written by the existing function.
- Public RPC remains `SECURITY INVOKER`; anonymous execute remains revoked; authenticated execute remains granted.
- No UI form or new workflow was added.

## Supabase verification

- Unauthenticated call rejected with the active-account/profile guard.
- Call with the existing active profile passed the authorization guard and reached the expected `SKU tidak ditemukan` validation for a deliberately nonexistent UUID.
- Metadata check: private implementation is SECURITY DEFINER behind the public SECURITY INVOKER wrapper; anon execute=false; authenticated execute=true.
- Audit constraint includes `UNIT_DETAILS_UPDATED`.
- Live inventory contained zero units during this test. Therefore the `is_present=false` exclusion was verified in the deployed function definition and both SQL predicates, but could not be exercised with a physical test unit without creating an inventory fixture. This is not claimed as an end-to-end unit movement test.

## Remaining adjacent issue

The function still creates a new variant for every edit even when specifications are unchanged. Price-only/no-op correction can collide with the unique Product/specification rule. This is tracked separately and is not included in this correction.

## Scope limitation

No browser UI test, full successful SKU movement, or production inventory mutation was performed.
