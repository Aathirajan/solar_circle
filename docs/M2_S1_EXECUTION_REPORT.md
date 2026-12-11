# M2 S1 Execution Report — preflight + static verification (NO database execution)

Status: **BLOCKED for execution** — no database route exists from this environment. This report records preflight evidence, static findings (including two real defects found and fixed), and exactly what remains for the operator.

## 1. Confirmed target project identity

- `DISPOSABLE_SUPABASE_URL` present: true; `DISPOSABLE_DB_PASSWORD` present: true (names only; values never printed, logged, or committed; password cleared from the process env after the single attempt).
- Project ref parsed from the authorized URL: `urcqdyqoleyvsrozfzxl` — matches the authorized target exactly.
- No fallback to preview (`sdqviulivyswrasldkgs`) or production (`ocxlnsubntsrmexxpqwr`) credentials occurred.
- HTTPS reachability: `https://urcqdyqoleyvsrozfzxl.supabase.co/rest/v1/` answers 401 as expected (route exists, auth required) — the project exists and is network-reachable; only the PostgreSQL wire route is missing here.
- Single direct `psql` attempt (`db.<ref>.supabase.co:5432`, `PGSSLMODE=require`, server-enforced read-only): DNS unresolvable in this shell (`could not translate host name`). No pooler guessing was performed (forbidden); redirect URLs were never touched.

## 2. Static preflight findings (this turn)

- **Batch-1 count corrected: 20 base tables, not 19.** `01`=13 tables (`pincodes mca_companies industrial_estates roofs msme_leads google_place_checks lead_roofs solar_insights visual_reviews imagery_records pipeline_jobs pipeline_runs api_usage`), `03`=5 (`udyam_raw nic_power api_caps pipeline_queue pipeline_settings`), `05`=1, `06`=1; plus 2 views (`lead_cards`, `google_checks_due`). The execution package's Stage-1 check was fixed (it had dropped `google_place_checks`); the file now asserts 20 BASE TABLE rows + 2 view rows separately (`information_schema.tables` counts views, so the split form is required).
- **04 disposable variant sanitized beyond cron removal:** the function body still hardcoded the production worker URL. The variant now points at the disposable project (single-ref substitution, diff-verified: header + 2 cron lines removed + 1 URL swapped, nothing else).
- **Rollback ordering verified:** `09_rollback.sql` drops policies → 3 functions → tables in reverse dependency order; `08_rollback` drops policies → helpers → index → constraints → `audit_log` last; all single-transaction files must be pasted whole (`08`, `09`, `10`, `11`, `12`); verify scripts except the two 08-matrix/11-workflow runners are read-only; the two self-rolling-back matrices must run whole and never COMMIT.
- **No pre-12 service_role write path into CRM tables** beyond the designed DEFINER RPCs; REVOKE coverage asserted in `12_verify`.
- **Frozen files byte-identical:** `09_crm_foundation.sql` = `3ABCDB7D…`, `09_crm_rollback.sql` = `48AE2F2…`, `09_verify_crm.sql` = `C892A1…` (match the M1 bundle). Working tree contains only additive untracked files; the 10 modified tracked files are pre-existing P1/expo work, untouched this turn.

## 3. Not executed (explicitly)

Zero SQL statements ran anywhere. No migrations applied. No verifiers, matrix cases, workflow tests, or rollback drill executed. No production or preview contact of any kind. Nothing committed or pushed.

## 4. What unblocks S1

Operator runs `M2_S1_EXECUTION_PACKAGE.md` Stages 0–7 top-to-bottom in the disposable dashboard SQL editor and returns the §9 evidence table. Recommended 04 handling: Option A (disposable variant, now production-URL-free). Key pre-execution gates for the operator: Batch-0 probe row, empty-DB table count, 05/06 presence, `cron.job` empty after the 04 decision, 08 matrix Section-B intentional failure observed + Section-C leftover-zero, 09_verify §2 green via 09c, 12_verify incl. `crm_owner` BYPASSRLS/NOLOGIN assertions, won-invariant = 0, rollback re-verification after each step.
