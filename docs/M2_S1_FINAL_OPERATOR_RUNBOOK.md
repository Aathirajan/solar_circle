# M2 S1 — Final Operator Runbook (disposable project ONLY)

Target: Supabase project `urcqdyqoleyvsrozfzxl`, Dashboard SQL Editor, postgres role. Never shared preview (`sdqviulivyswrasldkgs`), never production (`ocxlnsubntsrmexxpqwr`). No local-shell database access is used or needed.

File headers that say "run ONLY against preview" are overridden for this drill by explicit S1 authorization; every statement below runs on the disposable project first, and nothing here touches preview or production.

## Batch 0 — extensions pre-step (required once, idempotent)

`03_pipeline.sql` calls `extensions.gen_random_bytes` (needs pgcrypto) and `extensions.st_*` (needs postgis in the `extensions` schema), while `01_schema.sql:3` runs bare `CREATE EXTENSION IF NOT EXISTS postgis` with no schema. On a fresh project the bare form would install postgis into `public` while 03 expects it under `extensions`. Run first:

```sql
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
```

Stop if either errors. (`pg_cron`/`pg_net` come with 04 and are Supabase-managed.)

Then prove bare `gen_random_uuid()` resolves on the default `search_path`
(00b, 09 and 12 all call it unqualified): run `SELECT gen_random_uuid();`
and confirm one UUID row. If it errors, set the database default
`search_path` to include `extensions` before proceeding — do not edit the
migration files to schema-qualify the calls.

## Batch 1 — corpus foundation (01, 03, 05, 06)

Paste each whole file in order (none contains BEGIN/COMMIT, so order within a file is fixed; do not reorder, split, or omit statements):

1. `supabase/sql/01_schema.sql` — 13 tables, lead_cards + google_checks_due views, RLS on.
2. `supabase/sql/03_pipeline.sql` — helpers, columns, `msme_leads_dedupe` index + sequence, nic_power/api_caps/worker-token seeds (`ON CONFLICT DO NOTHING`), all `sc_*` RPCs. Top-level `UPDATE` backfill and `setval` are no-ops on an empty DB. The `DELETE` at `03:220` lives inside `sc_stage_roofs` and does not run at apply time.
3. `supabase/sql/05_verifications.sql`, `supabase/sql/06_rate_limits.sql` — advisory tables.

Batch 1 verification (stop on any FALSE):

```sql
SELECT 'tables_20' AS check_name,
  (SELECT count(*) = 20 FROM information_schema.tables
    WHERE table_schema='public' AND table_name IN (
    'pincodes','mca_companies','industrial_estates','roofs','msme_leads',
    'google_place_checks','lead_roofs','solar_insights','visual_reviews',
    'imagery_records','pipeline_jobs','pipeline_runs','api_usage',
    'udyam_raw','nic_power','api_caps','pipeline_queue','pipeline_settings',
    'lead_verifications','rate_limits')) AS ok;
SELECT 'views_2' AS check_name,
  (SELECT count(*) = 2 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='v'
      AND c.relname IN ('lead_cards','google_checks_due')) AS ok;
SELECT 'seeds' AS check_name,
  (SELECT (SELECT count(*) FROM public.nic_power) = 24
      AND (SELECT count(*) FROM public.api_caps) = 2
      AND (SELECT count(*) FROM public.pipeline_settings WHERE key='worker_token') = 1) AS ok;
SELECT 'no_cron_jobs' AS check_name,
  (SELECT count(*) = 0 FROM cron.job) AS ok;
```

Note: the Batch 1 count is 20, not 18 (13 in 01 + 5 in 03 + 1 + 1). If `cron.job` is not visible to your role, record `cron-unverifiable` instead of failing — but then 04 must stay held.

## 04 — HELD, operator decision required (do not apply blindly)

`04_schedule.sql:7` hardcodes the **production** worker URL and lines 12–13 arm two live `cron.schedule` jobs. Options (pick one, report which):
- **A (recommended):** apply `supabase/sql/04_schedule.disposable.sql` instead — byte-identical except the two `cron.schedule` lines are removed. Function loads, nothing is scheduled.
- **B:** apply `04_schedule.sql`, then immediately run `select cron.unschedule('solarcircle-worker'); select cron.unschedule('solarcircle-refresh-due');` and re-check `cron.job` is empty.
- **C:** rewrite the worker URL for the disposable project — NOT recommended (deviates from versioned source; requires its own review).

## Batch 2 — dashboard views (00 + verify)

1. Apply `supabase/sql/00_dashboard_views.sql` whole (no transaction wrapper; idempotent `OR REPLACE`/`IF NOT EXISTS`).
2. Run `supabase/verify/00_verify_dashboard_views.sql` whole. All checks must be TRUE; ACL eyeball must equal the documented set exactly.

## STOP GATE — tenant tables (BLOCKER, read first)

**`08_platform_auth_foundation.sql:44-53` refuses to run unless `organizations`, `members`, `subscriptions`, and `reservation_requests` already exist — and no versioned file in this repo creates them** (verified: only `audit_log` is created, by 08 itself at `08:189`). On a truly empty database, 08 aborts here by design. Run this pre-check before 08:

```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema='public'
  AND table_name IN ('organizations','members','subscriptions','reservation_requests')
ORDER BY 1;
```

- **All 4 present** (e.g. project was restored from a backup): proceed to Batch 3 and record where they came from.
- **Any missing: STOP.** Do not invent the DDL. Options: (a) authorize a follow-up read-only recovery task to version them as `00b_tenant_tables.sql` (same method as 00); (b) seed the disposable project from a sanitized backup. Applying 08+ without them is impossible, not merely risky.

## Batch 3 — platform auth (08 + verify)

1. Apply `supabase/sql/08_platform_auth_foundation.sql` whole (single BEGIN…COMMIT; never split).
2. Run `supabase/verify/08_verify_foundation.sql` whole — all TRUE.
3. Run `supabase/verify/08_rls_matrix.sql` in three parts (the file says so itself): Part A = everything through CASE 10; Part B = the first-login uniqueness INSERT alone (it MUST fail with a unique violation — any success is a blocker, then delete the probe row per the file's own instructions); Part C = the cleanup section through the final `leftover = 0` checks. Stop on any deviation.

## Batch 4 — CRM foundation (09 → 09c → verify)

1. Apply `supabase/sql/09_crm_foundation.sql` whole (single BEGIN…COMMIT).
2. Apply `supabase/sql/09c_crm_activities_archived.sql` (adds the `archived_at` column 09 omits on `crm_activities`; 09 stays byte-identical).
3. Run `supabase/verify/09_verify_crm.sql` whole — all TRUE, including §2 `archived_at_present` (now 5/5 via 09c) and §§7–9 invoker state.

## Batch 5 — backstops + throttle + mutations (10, 11, 12 + verify)

1. Apply `supabase/sql/10_seat_identity.sql` (single txn; `IF NOT EXISTS` indexes; no-op where 08's same-named constraint backstop already exists).
2. Apply `supabase/sql/11_rate_limit_rpc.sql` (single txn).
3. Apply `supabase/sql/12_crm_mutations.sql` whole (single txn; never split — grants, ownership, and all 10 DEFINER functions commit together or not at all).
4. Run `supabase/verify/12_verify_crm.sql` whole — all TRUE, including `authenticated` SELECT on all five CRM tables, service_role denial, `crm_owner` NOLOGIN + BYPASSRLS + ownership, `search_path=''`, and the won-invariant `= 0`.
5. Run `supabase/verify/10_crm_rls_matrix.sql` whole (self-contained BEGIN…ROLLBACK; leaves no rows).
6. Run `supabase/verify/11_crm_workflow.sql` whole (self-contained BEGIN…ROLLBACK; leaves no rows).

## Rollback + rebuild drill (same session, disposable only)

Reverse order, verifying after each step: run `12_rollback.sql` (it drops the 7 new functions, then YOU re-apply `09_crm_foundation.sql` whole as its step 2 — the file carries its own transaction, never nest it — then ownership/grant restore, conditional `crm_owner` drop); re-run `09_verify_crm.sql` (full pass expected). Then `11_rollback.sql`, `10_rollback.sql`, `09c_rollback.sql`, `09_crm_rollback.sql` (drops policies → functions → tables; verify absence), `08_rollback.sql` (exports `audit_log` first — its rows are otherwise lost), `00_rollback.sql` last.

Rebuild test: fresh database → Batch 0 → Batch 1 (+04 variant) → 00 → tenant tables (per STOP GATE outcome) → 08 → 09 → 09c → 10 → 11 → 12, re-running every verifier. Any failure is a repo gap, not a dashboard fix.

## Rollback completeness and irreversible operations

- Reversible without data implications: 10, 11 indexes/RPC (drop only); 09c (single column, NULL on fresh builds); 12 functions/grants/role (09 re-apply restores invoker state; `12_rollback.sql` is explicit that the three 09 bodies come from `09b_crm_functions.v1.sql`/09 re-apply, never pasted from memory).
- Irreversible: `audit_log` rows on 08 rollback (export first); any rows the operator inserted (seed data, test leads, pipeline outputs) dropped by 09/00 rollbacks; `crm_activities.archived_at` values on 09c rollback.
- `00_rollback.sql` and `12_rollback.sql` are safe ONLY on the database their forward migration built — never on preview/prod where the objects pre-date versioning.

## Unresolved risks and operator decisions

1. **Tenant-table DDL absent** (blocker): decide between recovery-as-00b vs restored backup before Batch 3. Nothing proceeds past 00 without it.
2. **04 scheduling**: pick option A, B, or C above; default is A.
3. **Postgres role**: run everything as the dashboard `postgres` role (superuser needed for `CREATE EXTENSION`, `ALTER ... OWNER`, `BYPASSRLS`); record the actual role used.
4. **`authenticated` SELECT on CRM tables** relies on Supabase default privileges plus 12's explicit grants — `12_verify` asserts it; treat any FALSE as a blocker, not a warning.
5. **09_rollback.sql drops live rows** on any database that has them; on the disposable drill DB this is expected and the point of the drill.
6. **Frozen files (`09.sql`, `09_verify.sql`, `09b`, `09_rollback.sql`, review bundle) must stay byte-identical** — re-hash after the drill (`3ABCDB7D…`, `48AE2F2…`, `C892A1…`).
