# M2 Database Migration Report

Target (authorized, never contacted this turn): disposable project `urcqdyqoleyvsrozfzxl`. Preview/prod untouched. No migration executed — all statuses below are STATIC unless marked otherwise.

## Corrected Batch 1A (Agent 1 verified)

Order: `01_schema.sql` → `03_pipeline.sql` → `05_verifications.sql` → `06_rate_limits.sql`. (`04_schedule.sql` HELD — see below. `02` never existed. `07` is reference-only.)

**Count fix:** expected table count is **20**, not 18 (01:13 + 03:5 + 05:1 + 06:1).
```sql
SELECT count(*) = 20 AS ok FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN (
 'pincodes','mca_companies','industrial_estates','roofs','msme_leads',
 'google_place_checks','lead_roofs','solar_insights','visual_reviews',
 'imagery_records','pipeline_jobs','pipeline_runs','api_usage',
 'udyam_raw','nic_power','api_caps','pipeline_queue','pipeline_settings',
 'lead_verifications','rate_limits');
```
Plus: 2 views (`lead_cards`, `google_checks_due`), 14 `sc_*` functions, seed rows (nic_power 24, api_caps 2, worker_token 1), no cron jobs.

**04 decision (required before Batch 1A executes):** `04_schedule.sql:7` hardcodes the production worker URL and lines 12–13 create live cron jobs. Options: (A) apply `supabase/sql/04_schedule.disposable.sql` (verified identical except cron lines removed) — RECOMMENDED; (B) apply 04 then immediately `unschedule` both jobs and verify `cron.job` empty; (C) rewrite the URL (requires explicit approval — not recommended).

## Full sequence (all static)

| # | File | Status |
|---|---|---|
| 0 | `00_dashboard_views.sql` + `00_verify` | authored, byte-verified vs live preview catalog |
| 1 | 01, 03, 05, 06 | reviewed clean (Agent 1); 04 held per above |
| 2 | 08 + `08_verify` + `08_rls_matrix` | reviewed (contract); needs disposable run |
| 3 | 09 + `09_verify` | reviewed; F1 found → needs 09c first for a green run |
| 3b | `09c_crm_activities_archived.sql` + rollback | NEW — closes F1 without touching 09 |
| 4 | 10, 11, `10_rollback`, `11_rollback` | reviewed; 10 needs `crm_owner`? No — plain indexes/RPC, fine |
| 5 | 12 + `12_verify` + `10_crm_rls_matrix` + `11_crm_workflow` | reviewed; lead-fixed (BYPASSRLS, grants, re-validation) |
| R | rollbacks 00/08/09/10/11/12 + frozen 09b | 12_rollback fixed by Agent 4 (deterministic re-apply-09 procedure) |

## Not executed (blocked on disposable connection)

Apply 00→12, all verifiers, RLS matrix, workflow tests, rollback drill, rebuild-from-repo test. Exact operator runbook: apply in the order above on the disposable project via SQL editor, running each verify file after its stage; stop on any FALSE and report it verbatim.
