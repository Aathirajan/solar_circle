# CRITICAL_BUGS — Must-fix before expo / production

Repo: `F:\solar_claude` | Branch: `phase0` | Commit: `1a9fb79` | Status: 4 untracked CRM files (`supabase/sql/09_crm_foundation.sql`, `supabase/sql/09_crm_rollback.sql`, `supabase/verify/09_verify_crm.sql`, `supabase/review/`). No source edits made during audit.
Verified this session: `npm run typecheck` PASS (exit 0), `npx vitest run` 12/12 PASS (keys 4, authz-pure 8).

## P0

### CB-01 [P0] Tenant isolation is app-layer only — 08/09 RLS authored, not applied
- File: [08_platform_auth_foundation.sql](supabase/sql/08_platform_auth_foundation.sql:3) (`CORRECTED, NOT APPLIED`), [09_crm_foundation.sql](supabase/sql/09_crm_foundation.sql:3) (`AUTHORED, NOT APPLIED`); live views unversioned per [07_schema_snapshot.sql](supabase/sql/07_schema_snapshot.sql:6).
- Evidence: all reads/writes go through service-role `db()` ([admin.ts](lib/supabase/admin.ts:7)) bypassing RLS; isolation depends on every caller remembering `canSeePincode`/`requireOrgRole`.
- Impact: one missed gate exposes cross-tenant lead/seat data. Blocks production.
- Fix: apply 08 (preview-first per its header gates), version `app_leads`/`pincode_stats` SQL into repo, re-run `08_rls_matrix` 10-case verify.
- Verify: `supabase/verify/08_verify_foundation.sql` + matrix pass; fresh-clone rebuild creates all views/policies.

### CB-02 [P0] Fresh rebuild from repo is impossible (dashboard-only migrations)
- File: [supabase/README.md](supabase/README.md) (dashboard-apply notes), [07_schema_snapshot.sql](supabase/sql/07_schema_snapshot.sql:6) (admits keys/policies not captured).
- Evidence: `app_leads` view + refresh fn + `app_accounts_subscriptions_stats` referenced by [data.ts](lib/data.ts:41) but SQL text absent from repo; 01-vs-07 type drift (lat/lng double vs numeric, counts smallint vs int).
- Impact: new environment cannot reproduce prod DB; expo hot-fix risky.
- Fix: commit the missing view SQL + reconcile snapshot drift; add `supabase/migrations/` runner or explicit apply-order doc.
- Verify: rebuild empty Supabase project from repo SQL only; `09_verify_crm.sql`-style checks pass.

### CB-03 [P0] Live DB/auth state unverified (05/06 applied? ADMIN_EMAILS? OTP delivery?)
- Files: `supabase/sql/05_verifications.sql`, `supabase/sql/06_rate_limits.sql`, [viewer.ts](lib/viewer.ts:84), [login/page.tsx](app/login/page.tsx:18).
- Evidence: README says "apply in the dashboard"; code degrades gracefully (fail-open throttle, advisory verifications) so missing tables are silent. OTP email depends on Supabase Auth config.
- Impact: login, reserve throttle, or verification writes can silently fail on stage.
- Fix: confirm tables/policies/grants on live project (preview ref in migration headers), set `ADMIN_EMAILS`, send one test OTP.
- Verify: one OTP round-trip; `rate_limits` row written on reserve; `lead_verifications` insert succeeds.

## P1

### CB-04 [P1] `/api/export` has no rate limit (2000 rows/request)
- File: [route.ts](app/api/export/route.ts:7).
- Evidence: subscriber-gated only ([route.ts](app/api/export/route.ts:10)); no throttle, 2000-row CSV per call.
- Impact: scraping + egress/API cost. Fix: per-user daily cap + row cap + audit. Verify: 2nd rapid export 429s.

### CB-05 [P1] Reserve throttle spoofable, racy, fail-open
- File: [actions.ts](app/p/%5Bpincode%5D/actions.ts:10).
- Evidence: IP from `x-forwarded-for` (spoofable, :32), select-then-update race (:13-17), catch returns `false` (fail-open, :19-23).
- Impact: spam reservations. Fix: atomic upsert + trusted-IP source + closed-fail or captcha on DB error. Verify: concurrent reserves counted once.

### CB-06 [P1] `addMember` silently cross-org moves linked users
- File: [actions.ts](app/admin/actions.ts:16).
- Evidence: line 22 updates `org_id` with no is-null guard and no source-org audit.
- Impact: user quietly leaves old org. Fix: require unlinked target (or explicit transfer flow) + audit source org. Verify: linked-user call rejected/logged.

### CB-07 [P1] Seat/registration check-then-insert races
- Files: [actions.ts](app/admin/actions.ts:31), [viewer.ts](lib/viewer.ts:62) (race documented in code NOTE 65-71).
- Impact: double seats / duplicate members under concurrency. Fix: unique-constraint backstop + handle `unique_violation`. Verify: parallel grantSeat yields one row.

### CB-08 [P1] CI has no test/lint; local build+audit never recorded
- File: [ci.yml](.github/workflows/ci.yml:1).
- Evidence: CI runs only `npm ci + typecheck + build`. No eslint config exists. `next build` + `npm audit` not run this audit.
- Impact: regressions ship silently. Fix: add `npm test` (+ lint) to CI; record one `next build` + `npm audit`. Verify: CI green with tests.

### CB-09 [P1] Demo depends on live network + inbox + async worker
- Files: [MapView.tsx](components/MapView.tsx:9), [login/page.tsx](app/login/page.tsx:18), [pipeline-actions.ts](app/admin/pipeline-actions.ts:12).
- Impact: offline projector, no-inbox machine, or invisible worker refresh kills the demo. Fix: pre-authed seeded user, preloaded CSV, offline map banner; never live-refresh on stage. Verify: airplane-mode walkthrough passes.
