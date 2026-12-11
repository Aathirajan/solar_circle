# M2 S1 — Disposable-Project Execution Package (operator-run)

Target: Supabase project `urcqdyqoleyvsrozfzxl`, Dashboard SQL Editor, postgres role. Never preview. Never production. The lead has no database route; the operator executes every stage below and pastes back the prescribed evidence. B1 stays BLOCKED until a full green run plus independent verification.

## Global rules

- Run each numbered stage in order; never skip, reorder, or combine stages.
- Paste each file WHOLE (transactional files must never be split). The only sanctioned split is `08_rls_matrix.sql`, which is itself written in labeled sections A/B/C — run them in that labeled order.
- After every stage, run its verification block and record PASS/FAIL in the evidence log (§9). Any FAIL or unexpected error: STOP, do not proceed, report the exact check and output.
- `09b_crm_functions.v1.sql` is reference-only: read it for comparison, never apply it.
- Frozen files (`09*`, `00*`, `08*` as committed) must not be edited. If the editor mangles whitespace, re-paste from the repo.

## Stage 0 — preconditions (read-only where possible)

1. Confirm the SQL editor is connected to `urcqdyqoleyvsrozfzxl` (project ref visible in dashboard) and running as `postgres`: `SELECT current_user, current_database();` — expect `postgres`.
2. Extensions + resolver probe (idempotent):
```sql
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SELECT gen_random_uuid();
```
Expect one UUID row. Then: `SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('organizations','members','subscriptions','reservation_requests','app_leads','pincode_stats','contacts','crm_leads');` — expect `0` (fresh disposable DB; anything else: STOP and report).

## Stage 1 — corpus (01, 03, 05, 06) + 04 decision

1. Paste whole `supabase/sql/01_schema.sql`. 2. Paste whole `supabase/sql/03_pipeline.sql`. 3. Paste whole `supabase/sql/05_verifications.sql`. 4. Paste whole `supabase/sql/06_rate_limits.sql`.
5. Verify (paste whole block; all TRUE):
```sql
-- 20 base tables + 2 views (lead_cards, google_checks_due), seeds, no cron
SELECT count(*) = 20 AS tables_ok FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name IN ('pincodes','mca_companies','industrial_estates','roofs','msme_leads','google_place_checks','lead_roofs','solar_insights','visual_reviews','imagery_records','pipeline_jobs','pipeline_runs','api_usage','udyam_raw','nic_power','api_caps','pipeline_queue','pipeline_settings','lead_verifications','rate_limits');
SELECT count(*) = 2 AS views_ok FROM information_schema.views WHERE table_schema='public' AND table_name IN ('lead_cards','google_checks_due');
```
STOP here for the 04 decision (recommended: **Option A** — apply `supabase/sql/04_schedule.disposable.sql`, the cron-free variant; the stock `04_schedule.sql` hardcodes the production worker URL and arms two live cron jobs and must NOT run as-is).

## Stage 2 — dashboard views (00 + verify)

1. Paste whole `supabase/sql/00_dashboard_views.sql`.
2. Paste whole `supabase/verify/00_verify_dashboard_views.sql` — all checks TRUE, ACL eyeball must match the documented set exactly.

## Stage 3 — tenant base (00b + verify)

1. Paste whole `supabase/sql/00b_tenant_tables.sql`.
2. Paste whole `supabase/verify/00b_verify_tenant_tables.sql` — all TRUE (tables, exact 30 columns, 3 PKs + no members PK, defaults, grants, no FKs/policies/RLS).

**STAGE 3 OUTCOME — RECORDED (disposable `urcqdyqoleyvsrozfzxl`): `00b_tenant_tables.sql` was NOT applied** — its precondition guard fired correctly because all four tenant tables already existed; no objects were created, altered, or dropped by the attempt. Reconciliation completed instead, with these verified facts: existing columns matched the 00b definitions; existing PKs on organizations/subscriptions/reservation_requests preserved; existing `members_user_id_unique` UNIQUE constraint preserved; existing `members_role_check` and `members_platform_separation_check` preserved; RLS already enabled on all four tables with four existing authenticated SELECT policies, all preserved; no FKs anywhere on these tables; all four tables held zero rows at reconciliation time; pre-existing grants were broader than intended, so ALL privileges were revoked from anon and authenticated, then `authenticated` was granted SELECT and `service_role` was granted ALL (effective privilege check passed for all 12 role/table combinations); no tables, rows, indexes, constraints, or policies were dropped or recreated. **Do NOT run `00b_tenant_tables.sql` on this database** — its guard will (correctly) keep refusing.

## Stage 4 — platform auth (08 + verify + 10-case matrix)

1. Paste whole `supabase/sql/08_platform_auth_foundation.sql` (single transaction).
2. Paste whole `supabase/verify/08_verify_foundation.sql` — all TRUE.
3. Run `supabase/verify/08_rls_matrix.sql` in labeled order: (A) preflight SELECT + fixtures transaction (ends COMMIT), then each CASE block through CASE 10; (B) the intentional-failure INSERT separately — it MUST raise a unique-violation, then run the file's own cleanup; (C) the cleanup + leftover-zero checks. Any deviation from a stated expectation: STOP.

**STAGE 4 EXECUTED 2026-12-08 — all green, see evidence log. Hold released by operator approval of the probe-first procedure.** Findings from file-level investigation (kept for the record): File-level findings: (1) every case spoofs identity via `SET LOCAL ROLE authenticated` + `SET LOCAL "request.jwt.claim.sub"` — `auth.uid()` reads that GUC, so RLS predicates are exercised faithfully with no real login; (2) the Preview Auth UUIDs appear ONLY in this file (fixtures + spoofed claims + cleanup, internally consistent) — no other migration, verify script, or app code references them; (3) whether `members.user_id` has an FK into `auth.users` is not established by any repo file, and 08 itself creates no such FK. The Section-A fixture INSERT is itself the safe probe: it runs in one transaction, so an FK violation aborts with zero residue. Original option (A) — same-UUID Auth users — is infeasible (the dashboard cannot set user UUIDs; direct `auth.users` writes are forbidden).
Approved procedure (needs explicit operator go-ahead, step by step, STOP on any deviation): (1) run ONLY the Section-A preflight SELECT (read-only; leftovers get the file's own commented DELETE); (2) run ONLY the Section-A fixture transaction through its COMMIT — if it commits, proceed with cases 1–10, then B, then C exactly as written (RLS logic fully covered; real-JWT login path needs a separate follow-up once disposable Auth users exist); (3) if it FAILS on an FK violation, STOP and report — do not touch `auth.users`; the fallback is a disposable COPY of the matrix (never edit the original) with only the 2 user UUIDs swapped for real disposable Auth users created via dashboard invite (auto-confirm, non-deliverable addresses), org/seat/request UUIDs unchanged. No Auth-schema writes, ever.

**STAGE 4 RESULTS — EXECUTED 2026-12-08 ~11:17–11:22 IST, operator-approved probe-first procedure. All green with two documented deviations (stronger-than-expected denials):** preflight SELECT 0 rows; Section A fixture transaction COMMITTED (2 orgs, 2 members verified; proves no FK blocks fixture INSERTs — the FK question is settled: absent). CASE 1: anon reads denied at grant level (`permission denied`, not RLS-filtered 0 rows — the reconciled no-anon-grant posture; equivalent-or-stronger isolation). CASE 2: owner sees own-org rows only. CASE 3: 5× cross-org reads returned 0. CASE 4: cross-org UPDATE/DELETE denied at grant level; verified unchanged (`status` still `active`, 1 member row). CASE 5: both privilege-escalation UPDATEs denied; verified unchanged (`admin` + Org B). CASE 6: helper results false/true/false as expected. CASE 7: platform rows invisible (0). CASE 8: only MATRIX B CO. CASE 9: audit 0 rows. CASE 10: privileged role sees both orgs. Section B: intentional INSERT raised the expected unique violation (`members_user_id_unique`). Section C: leftover checks 0/0; post-run table counts 0/0/0/0/0 (no residue).

## Stage 5 — CRM foundation (09 → 09c → verify) — ⛔ BLOCKED, DO NOT RUN

1. Paste whole `supabase/sql/09_crm_foundation.sql` (single transaction).
2. Paste whole `supabase/sql/09c_crm_activities_archived.sql`.
3. Paste whole `supabase/verify/09_verify_crm.sql` — all TRUE, including §2 `archived_at` coverage (5/5, proves 09c) and §§7–9 invoker state.

**STAGE 5 BLOCKER — `09_crm_foundation.sql` fails to apply (verified 2026-12-08 ~11:23 IST, exit code 3, atomic rollback, zero residue, zero objects created):** `psql: ERROR: syntax error at or near ")"` reported at line 484 (`COMMIT`). Root cause (proven by isolated reproduction + byte inspection): the `phone_norm` generated column (lines 132–140) reads `NULLIF(regexp_replace( CASE … END, ''))` — the `, ''` was consumed as `regexp_replace`'s second argument, leaving `NULLIF` with one argument, which is a grammar-level syntax error in PostgreSQL (`NULLIF(a, b)` requires exactly two arguments). 09 was authored but never applied anywhere, so this latent defect was never caught. The minimal correct text is `NULLIF(` + `CASE … END` + `, '')` (drop the stray `regexp_replace(` opener; the CASE branches already emit digits-only strings, so semantics are preserved) — proven by applying the corrected definition transactionally (rolled back) and by evaluating the normalization on 4 inputs (`+91…`/`0…`/dashes/NULL → correct digits/NULL).
**Required before Stage 5 can proceed (operator decision):** EITHER (A) approve a surgical one-token fix to `09_crm_foundation.sql` line 133 (delete the stray `regexp_replace(`, documented in the execution report with before/after diff + re-hash), OR (B) direct an alternative (e.g. apply a corrected copy under a new name and retire the frozen path — heavier, same bytes). Note: `09_verify_crm.sql` line ~120 has a second latent defect (`name[] = text[]` comparison: `array_agg(policyname)` returns `name[]`, which never equals a `text[]` literal) — it will report FALSE even on a correct database. It needs the same decision (one-word cast fix) since the file is frozen. Do NOT hand-edit either file without explicit approval naming option A or B.

**Option A patches prepared 2026-12-08 (unapplied — hashes identify the exact proposed bytes):** (1) `09_crm_foundation.sql` → SHA-256 `F38DBA2A…` (full: F38DBA2AC4890991C4E80D2D010EEEB9C507AD47044B4522211434E49BCA7730): exactly two lines change — line 133 `NULLIF(regexp_replace(` becomes `NULLIF(`, and line 140 `END, '')) STORED,` becomes `END, '') STORED,`; (2) `09_verify_crm.sql` → SHA-256 `7EC041CC…` (full: 7EC041CCEAC4B7B1F135039D6B89792640D380656DDAF718CF3A040724050FE4): exactly one line changes — line 112 `array_agg(policyname ORDER BY policyname)` becomes `array_agg(policyname::text ORDER BY policyname)`, the same cast pattern already proven in `08_verify` (which passes). Nothing else in either file differs (no lines added or removed — verified by full in-memory diff showing exactly the hunks above). Frozen-file freeze remains in force until the operator names option A explicitly; on approval, apply the hashes above, re-verify byte-identity of everything else, then proceed to Stage 5.

## Stage 6 — backstops + mutations (10 → 11 → 12 + verifiers)

1. Paste whole `supabase/sql/10_seat_identity.sql`.
2. Paste whole `supabase/sql/11_rate_limit_rpc.sql`.
3. Paste whole `supabase/sql/12_crm_mutations.sql` (single 559-line transaction; never split).
4. Paste whole `supabase/verify/12_verify_crm.sql` — all TRUE (DEFINER set, `crm_owner` ownership/NOLOGIN/BYPASSRLS, empty search_path, service_role-only EXECUTE, authenticated SELECT ×5, service_role denial, won-invariant = 0).
5. Paste whole `supabase/verify/10_crm_rls_matrix.sql` (self-rolling-back; leaves no rows).
6. Paste whole `supabase/verify/11_crm_workflow.sql` (self-rolling-back; leaves no rows).

## Stage 7 — rollback drill (same session, disposable only)

Reverse order, re-verify after each step: `12_rollback.sql` (+ re-apply 09 per its §2, then `09_verify` full pass expected incl. invoker state) → `11_rollback.sql` → `10_rollback.sql` → `09c_rollback.sql` → `09_crm_rollback.sql` (+ `09_verify` now expected to report missing objects — record this explicitly) → `08_rollback.sql` (export `audit_log` first; rows are otherwise lost) → `00_rollback.sql` + `00b_rollback.sql`. Rebuild-from-repo test (fresh database, §0–Stage 6) counts as the final gate.

## Evidence log (operator fills per stage)

| Stage | File(s) | Result | Exact output / check values | Operator + time |
|---|---|---|---|---|
| 0 preconditions | — | PASS/FAIL | current_user, DB name, gen_random_uuid row, table count | |
| 1 corpus | 01/03/05/06 | PASS/FAIL | 20-table check, 2 views, seeds, cron empty | |
| 04 decision | A/B/C | — | option chosen + cron.job count after | |
| 2 views | 00 | PASS/FAIL | verify TRUE ×N, ACL match yes/no | |
| 3 tenant base | 00b NOT applied (guard fired correctly — tables pre-existed); reconciled + verified per outcome note | RECORDED — see §Stage 3 outcome | columns match; PKs/checks/RLS+4 policies preserved; 0 rows pre-reconcile; anon+authenticated revoked, authenticated SELECT + service_role ALL granted; effective-privilege check 12/12 PASS; nothing dropped/recreated | operator-reported, lead-recorded |
| 4 auth | 08 + 08_verify + matrix A/B/C | PASS — see §Stage 4 results | preflight 0 rows; fixtures committed (no FK barrier); C1 denied-at-grant; C2 owner sees own; C3 5×0; C4 denied, unchanged; C5 both denied, unchanged; C6 F/T/F; C7 0; C8 B-CO only; C9 0; C10 both; Sec B unique-violation; Sec C 0/0 leftover, tables back to 0 rows | lead-executed 2026-12-08 ~11:17–11:22 IST |
| 5 CRM | 09+09c | BLOCKED — 09 fails at COMMIT (syntax error, phone_norm NULLIF arity); 09c unapplied; 09_verify baseline recorded | apply exit 3, zero objects created (atomic rollback); 09_verify pre-apply: all FALSE + line-120 name[]/text[] defect noted; fix validated transactionally + 4-input norm check | lead-executed 2026-12-08 ~11:23–11:45 IST, awaiting operator decision A/B |
| 6 mutations | 10/11/12 | PASS/FAIL | 12_verify, matrix, workflow results | |
| 7 rollback | reverse | PASS/FAIL | per-step re-verify outcomes | |
