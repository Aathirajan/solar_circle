# LIVE_ENVIRONMENT_STATUS — read-only verification (no writes, no migrations, no config changes)

Date (UTC): 2026-12-07. Repo `F:\solar_claude`, branch `phase0`, commit `1a9fb79`.
Method: redacted env parsing (names + project refs only, never values) + two read-only REST probes (`select=*&limit=1`, one service-role, one anonymous) + SQL/code inspection. Probe scripts live in `%TEMP%` (`probe.mjs`, `anonprobe.mjs`) and contain no hardcoded secrets.

## 1. Verified project references (non-secret)

- Local development active (`NEXT_PUBLIC_SUPABASE_URL` in `.env.local`): preview ref `sdqviulivyswrasldkgs`.
- Preview/staging (`PREVIEW_SUPABASE_URL` in `.env.local`): same preview ref `sdqviulivyswrasldkgs`. There is NO separate staging project — local dev and preview share one project.
- Production: ref `ocxlnsubntsrmexxpqwr`, from [`.env.example`](.env.example:2) + [`supabase/README.md`](supabase/README.md:3) + the never-run-against-production gates in [`08`](supabase/sql/08_platform_auth_foundation.sql:4) / [`09`](supabase/sql/09_crm_foundation.sql:4). Not probed (no connection made to production).
- `NEXT_PUBLIC_SITE_URL` in `.env.local`: `http://localhost:3000` (dev only — must change + allow-list before any hosted expo/prod use).
- `ADMIN_EMAILS`: present (name only, value not printed). Email delivery / SMTP / redirect allow-list are dashboard settings and were NOT verified (no dashboard access, no OTP sent).
- Vercel-connected vs aspirational: unverified (carried from prior audit).

## 2. Database object inventory (live preview `sdqviulivyswrasldkgs`, read-only)

Service-role probe (`limit=1`, bypasses RLS — proves existence, not access):

| Object | Exists | Rows (limit-1 sample) |
|---|---|---|
| organizations | yes | 0 |
| members | yes | 1 (consistent with preserved `org_id NULL` admin row) |
| subscriptions | yes | 0 |
| reservation_requests | yes | 0 |
| rate_limits (06) | yes | 0 |
| lead_verifications (05) | yes | 0 |
| pincodes | yes | sample returned |
| msme_leads | yes | sample returned |
| app_leads (view) | yes | sample returned |
| pincode_stats (view) | yes | sample returned |
| pipeline_queue | yes | 0 |
| pipeline_settings | yes | 0 |
| api_caps | yes | sample returned |
| audit_log | yes | 0 (table exists; 08 policies/helpers still unconfirmed — see §3) |
| contacts / opportunities / crm_leads / crm_activities / projects (09) | NO (404 schema-cache) | — |
| app_accounts_subscriptions_stats (that exact name) | NO (404) | — (README name; actual object may differ — see §6) |

Anonymous (publishable-key, no JWT) probe: `members`, `organizations`, `app_leads`, `lead_verifications`, `rate_limits` all return 0 rows (denied/empty to anon); `pincode_stats` returns 1 row (public aggregate readable — matches the anonymous discovery design).

## 3. Migration application status (observed, not inferred from README)

- `05_verifications.sql`: APPLIED on preview (table answers live). RLS/policies/grants on it: unverified via REST.
- `06_rate_limits.sql`: APPLIED on preview (table answers live). Contents empty (0 rows).
- `08_platform_auth_foundation.sql`: NOT APPLIED (header states `CORRECTED, NOT APPLIED`, [08](supabase/sql/08_platform_auth_foundation.sql:3); no contrary live evidence — SELECT-only org policies, helper grants, and write-denial posture cannot be confirmed via REST and no policy change was made to check).
- `09_crm_foundation.sql`: NOT APPLIED (header states `AUTHORED, NOT APPLIED`, [09](supabase/sql/09_crm_foundation.sql:3); all 5 tables 404 live).
- `app_leads` / `pincode_stats`: EXIST live but their DDL/refresh function is unversioned (see §6).
- Refresh functions, indexes, `pg_cron`/`pg_net` state, RLS enabled flags, policy list, grants: NOT verifiable via REST — need dashboard or a read-only SQL session (`08_verify_foundation.sql`); no such session was opened.

## 4. Authentication status

- Mechanism: email OTP magic link ([page.tsx](app/login/page.tsx:18), `emailRedirectTo = NEXT_PUBLIC_SITE_URL + /auth/callback`); callback handles `code` + `token_hash` ([route.ts](app/auth/callback/route.ts:12)), success → `/account`, failure → `/login?e=auth` with expired-link notice.
- First-login provisioning deps: `members` exists (1 row); `ADMIN_EMAILS` present; BUT the `members.user_id` unique constraint the code NOTE demands ([viewer.ts](lib/viewer.ts:65)) is unconfirmed, so the concurrent-first-login race is still open.
- Invite flow redirect ([actions.ts](app/admin/actions.ts:25)) also builds on `NEXT_PUBLIC_SITE_URL` (localhost) — breaks on any hosted URL until updated + allow-listed.
- Unverified (dashboard-only, no OTP sent per instructions): Supabase Auth OTP/magic-link enablement, email/SMTP deliverability, redirect-URL allow-list, JWT expiry, rate limits on OTP sends.

## 5. RLS security review (as actually observed)

- Anon: sensitive tables/views return nothing; public `pincode_stats` reads fine. No anon leak observed on preview.
- Authenticated (user JWT): NOT tested (no user session minted — doing so would be a write-adjacent auth event; left untested deliberately).
- Service-role (the app's `db()` path, [admin.ts](lib/supabase/admin.ts:7)): bypasses RLS by design. Current tenant isolation therefore rests ENTIRELY on app-level gates (`canSeePincode`, `requireOrgRole`). RLS must never be claimed to protect service-role queries.
- 08's SELECT-only org policies + `is_org_member`/`has_org_role` grants ([08](supabase/sql/08_platform_auth_foundation.sql:179)) exist only on paper until applied; 05/06 enable RLS with no policies (deny-by-default for anon/authenticated, invisible to service-role).

## 6. Missing SQL objects (rebuild blockers)

1. `app_leads` view DDL + `pincode_stats` view DDL + unique index + refresh function — live but not in repo (07 admits views live elsewhere, [07](supabase/sql/07_schema_snapshot.sql:8)).
2. `app_accounts_subscriptions_stats` migration body — name from README ([README](supabase/README.md:9)) 404s under that exact name; capture verbatim.
3. Dashboard app-table DDL with keys/defaults/policies (07 captures columns/types only, [07](supabase/sql/07_schema_snapshot.sql:6)).
4. `members.user_id` unique-constraint confirmation (code NOTE, [viewer.ts](lib/viewer.ts:65)).
5. Type reconciliation: 01-vs-07 drift (lat/lng double vs numeric, counts smallint vs int, `nic_power`, id types).

## 7. Production security blockers (unchanged)

App-layer-only isolation; unversioned views; unverified OTP/deliverability/redirects; localhost site URL; unthrottled export + spoofable/fail-open reserve throttle; silent cross-org `addMember`; seat/registration races; CI without tests. See `CRITICAL_BUGS.md` CB-01..CB-09.

## 8. Exact safe next steps (read-only first, then dashboard-only)

1. Dashboard (preview `sdqviulivyswrasldkgs`): confirm 05/06 RLS+grants, `app_leads`/`pincode_stats` RLS+grants + refresh fn body, `members.user_id` constraint, Auth OTP + redirect list, email deliverability (one test OTP only with explicit approval).
2. Run read-only `supabase/verify/08_verify_foundation.sql` + `08_rls_matrix.sql` against preview (fixtures + cleanup per doc); do NOT apply 08/09 before expo.
3. Version the missing view/migration SQL into the repo; reconcile 01-vs-07 drift.
4. Set hosted `NEXT_PUBLIC_SITE_URL` + Supabase redirect allow-list for the expo machine; use a pre-authed seeded subscriber (never live-OTP on stage); preload CSV; offline map banner.

## GO / NO-GO

- **GO (conditional): expo demo on the EXISTING preview-backed app**, scoped to the safe path (anonymous discovery → pincode → reserve → admin triage → CSV with seeded subscriber), after step 1 confirms OTP/redirects OR the demo uses a pre-authed session with live login avoided. No migrations, no writes, no config changes beyond the site-URL/redirect allow-list.
- **NO-GO: any production use** (or treating preview as production) until 08 is applied+verified, missing SQL is versioned, auth/deliverability is proven, and CB-01..CB-08 are closed.
