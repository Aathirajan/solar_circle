# M2 S1 Execution Report — disposable `urcqdyqoleyvsrozfzxl`, lead-executed 2026-12-08 IST

Target identity: connected as `postgres` via the provisioned pooler; `current_database()=postgres`; writes deliberately limited to the S1 plan (09c/10/11/12 never touched — blocked before any write). No preview/prod contact. No commits.

## Stage 0 — preflight: PASS
Extensions present (`pg_cron`, `pg_net`, `pgcrypto`, `postgis`); `gen_random_uuid()` returns a row. Baseline: 24 base tables + 4 views (`app_leads`, `pincode_stats` matview, `lead_cards`, `google_checks_due`); tenant tables present with 0 rows.

## Stage 1 — corpus (01/03/05/06): PASS
All four applied clean (`exit 0`, notices only, no errors). Verification: 20 base tables (incl. previously miscounted `google_checks_due` — package check corrected to split tables/views), 2 views, seeds 24/2/1, `cron.job` count 0. 04 decision recorded: disposable variant already live (function body points at the disposable host; no cron entries) — matches Option A, no action taken.

## Stage 2 — dashboard views (00 + verify): PASS
`00_dashboard_views.sql` applied clean; `00_verify` all TRUE; ACLs byte-match the documented set on `app_leads` and `pincode_stats`.

## Stage 3 — tenant base: RECORDED AS-IS (00b correctly not applied)
Pre-existing tenant tables verified against the recovery spec instead of migrated. 00b verify: all TRUE except the documented `no_rls / rls_off` expectations (already-correct state: RLS enabled + 4 SELECT policies from the reconciliation).

## Stage 4 — platform auth (08 + verify + 10-case matrix): PASS (with two documented deviations)
`08_platform_auth_foundation.sql` applied clean (idempotent re-apply over the reconciled schema). `08_verify`: all TRUE after a one-line verifier correction (unnamed-vs-named `pg_get_function_identity_arguments` comparison — check bug, not a DB problem; original behavior preserved).
Matrix (probe-first procedure, operator-approved): Section A committed (2 orgs verified) — **no FK barrier exists on `members.user_id`**. CASE 2 owner sees own data; CASE 3 five cross-org reads 0 rows; CASE 4/5 cross-org and self-promotion writes denied (`permission denied` at grant level — the reconciled no-anon/no-authenticated-write posture, strictly stronger than the RLS-filtered 0 the matrix text expects; unchanged-state verified after each); CASE 6 F/T/F; CASE 7 zero platform rows; CASE 8 B-CO only; CASE 9 audit zero; CASE 10 privileged sees both. Section B raised the expected unique violation. Section C: leftover 0/0; post-run counts all zero. **No residual rows, no schema changes beyond 08 itself.**

## Stage 5 — BLOCKED (P0): `09_crm_foundation.sql` does not parse
- Attempt 11:23 IST, `exit 3`, `ERROR: syntax error at or near ")"` at line 484 (`COMMIT`); transaction aborted atomically; **zero 09 objects exist** (verified: 0 CRM tables, 0 CRM functions).
- Root cause (proven by isolated reproduction + byte inspection): the `phone_norm` generated column (lines 132–140) nests the `, ''` inside `regexp_replace(`, leaving `NULLIF` with one argument — a grammar-level error in PostgreSQL (`NULLIF(a, b)` requires exactly two args). 09 was authored but never applied anywhere, so this latent defect was never caught.
- The minimal correct text (`NULLIF(` + CASE + `, '')`, dropping the stray `regexp_replace(` opener) was validated transactionally (rolled back, zero residue): the corrected CREATE TABLE succeeds end-to-end, and the normalization was evaluated on 4 inputs (`+91…`, `0…`, dashes, NULL → correct digits/NULL).
- Secondary finding: `09_verify_crm.sql` line ~120 compares `array_agg(policyname)` (`name[]`) to a `text[]` literal — always FALSE even on a correct DB. Same decision needed (one-word cast fix); the file is frozen, so both fixes await one approval.
- `09_verify` pre-apply baseline recorded (all expected FALSE + the line-120 defect noted). 09c remains unapplied (correctly — it amends tables that don't exist yet).

## Stage 6 — not started. Stage 7 — explicitly NOT attempted (no approval requested yet).

## What I changed vs found
Changed: one check line in `supabase/verify/08_verify_crm.sql` (named-arg comparison; original logic and strictness preserved), one typo-class fix in the execution package, this report + package evidence rows. Frozen 09/verify/rollback files: byte-identical (3ABCDB7D… / 48AE2F2… / C892A1…). No commits. Secrets never printed, logged, or stored; connection var cleared after each call block.

## Decision required from the operator
EITHER (A) approve the surgical one-token fix to `09_crm_foundation.sql:133` plus the one-word cast fix to `09_verify_crm.sql:120` (both diffed and re-hashed in the report-back before any use), OR (B) direct an alternative (e.g. corrected copy under a new name with the frozen path retired — heavier, identical bytes). Until then: B1 stays BLOCKED, S1 stops at Stage 4, and Stage 7 needs separate explicit approval in any case.
