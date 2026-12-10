# DATABASE_AUDIT (no Prisma; Supabase Postgres; no writes performed)

## Engine
No `prisma/` dir, no prisma/pg/drizzle deps. DB via PostgREST + raw SQL in `supabase/sql/`. Pooling is Supabase-managed; app uses one cached service client ([admin.ts](lib/supabase/admin.ts:6)) + per-request auth client ([server.ts](lib/supabase/server.ts:7)).

## Findings

### DB-01 [P0] Rebuild gap — live-only views, admitted snapshot holes, type drift
- Files: [07_schema_snapshot.sql](supabase/sql/07_schema_snapshot.sql:6) (PKs/FKs/defaults/triggers/policies NOT captured), [supabase/README.md](supabase/README.md), [data.ts](lib/data.ts:41) (uses `app_leads`, `pincode_stats` with no committed DDL).
- Drift: 01-vs-07 lat/lng double vs numeric, mfg counts smallint vs int, `nic_power` smallint vs int, ids bigserial vs bigint + live-only columns.
- Fix/verify: as CB-02.

### DB-02 [P1] Tenant RLS authored but not applied; writes bypass RLS
- Files: [08_platform_auth_foundation.sql](supabase/sql/08_platform_auth_foundation.sql:3) (SELECT-only org policies, no write policies), [admin.ts](lib/supabase/admin.ts:7).
- Evidence: `reservation_requests` scoped by `user_id=auth.uid()` not `org_id` (08:235-243); audit best-effort ([authz.ts](lib/authz.ts:72)).
- Fix: apply 08 preview-first, add write policies or keep service-role + gate tests, run 10-case RLS matrix. Verify: cross-org select/insert denied at DB layer.

### DB-03 [P1] Race-prone app transactions (no multi-statement txns in app)
- Files: [actions.ts](app/admin/actions.ts:31) (grantSeat count-then-insert), [viewer.ts](lib/viewer.ts:62) (select-then-insert, code-noted race), [actions.ts](app/p/%5Bpincode%5D/actions.ts:10) (rate-limit RMW).
- Counterpoint: 09 RPCs hold `FOR UPDATE` locks + idempotency replay + `unique_violation` backstop (09:316-482, granted service_role only); `sc_charge` atomic UPDATE..WHERE; `pipeline_queue` partial unique one-open-per-pin (03:41-68).
- Fix: unique backstops + upserts. Verify: parallel-insert tests yield single row.

### DB-04 [P2] FK coverage uneven; orphans possible
- File: `supabase/sql/01_schema.sql:1-217`. CASCADE only on `google_place_checks`/`lead_roofs` → `msme_leads`; `lead_roofs.roof_id→roofs`, insights/reviews, imagery are NO ACTION; `msme_leads` refs NO ACTION.
- Fix: decide RESTRICT vs CASCADE per relation (09 already uses RESTRICT/CASCADE deliberately: 09:250-274). Verify: delete-parent probes behave as specified.

### DB-05 [P2] No migrations runner; dashboard-applied order only
- Evidence: no `supabase/migrations/` dir; order lives in README + 08/09 preconditions + verify scripts (`08_verify_foundation`, `09_verify_crm`, `08_rls_matrix`).
- Fix: add runner or numbered apply-order doc with checksums. Verify: clean-project apply passes.

### DB-06 [P3] `rate_limits(ip,day)` PK + `lead_verifications`/`audit_log` growth without retention
- Files: `supabase/sql/06_rate_limits.sql:3`, `05_verifications.sql:4`, 08 `audit_log` (index org_time).
- Fix: retention/cleanup cron. Verify: pg_cron job present and old rows pruned.
