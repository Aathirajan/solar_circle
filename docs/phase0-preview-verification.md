# SolarCircle Phase 0 — Preview Verification Pack

Branch: `phase0`. Baseline: `bc33523`. Batches so far: `b125458`, `9c518b5`
(plus the Batch 4 commit on top — see log).

## Explicit statements

- **RLS enabled does NOT yet mean tenant isolation.** All 24 public tables
  have RLS on with no application tenant policies; every read/write goes
  through the service-role client with app-level checks (`canSeePincode`,
  `requirePlatformAdmin`). Isolation is app-layer only and must be proven
  per-surface by the matrix below.
- **Production (`ocxlnsubntsrmexxpqwr`) has not been modified.** All work is
  local commits on `phase0`. No database connection has been made by the
  agent beyond one earlier read-only head-count probe; no writes, no
  migrations, no secrets touched.

## Completed Phase 0 work

- `lib/authz.ts`: `requirePlatformAdmin` + uuid/email/pincode validators.
- Admin writes validated (emails, org existence, uuid/integer ids, known
  cap skus); seat grants enforce mutual exclusion both directions (cap 3).
- Reservation form rejects malformed optional email; verification month
  strictly `YYYY-MM`; auth callback failures surface on the login screen.
- Account page shows the signer's own reservation requests + status.
- Pincode pages show live seat availability; admin roster shows roles;
  End-seat requires two-tap confirmation; `PipelinePanel` re-checks admin.
- Draft-only `supabase/sql/drafts/08_authz_foundation.draft.sql`
  (audit_log + `is_org_member`/`has_org_role`, grants reviewed). Unapplied.

## Known limitations (no schema changes allowed yet)

- First-login `members` insert can race: repo never establishes a unique
  constraint on `members.user_id` (see code NOTE in `lib/viewer.ts`).
- Rate limiter stays fail-open + IP-spoofable; atomicity needs a migration.
- No audit writes yet (table is draft-only); no automated tests in repo.

## Owner-side prerequisites (all still open)

1. Preview project ref `sdqviulivyswrasldkgs` credentials visible to the
   agent session (never pasted into chat).
2. Production backup: archive + SHA-256 + row counts + exact timestamp.
3. Dashboard verification: app-table migration bodies, `app_leads`,
   `pincode_stats` (+ unique index), `refresh_pincode_stats()`, live key/
   policy/cron/storage/Auth findings.

## Executable checklists (run in order, stop on any failure)
Scripts (preview only, never production): `supabase/verify/08_verify_foundation.sql`
(read-only catalog checks), `supabase/verify/08_rls_matrix.sql` (fixtures + 10 cases + cleanup).

### A. Identity (read-only)
- [ ] `git status` clean on `phase0`; `PREVIEW_SUPABASE_URL` string-matches
      `https://sdqviulivyswrasldkgs.supabase.co` (value never printed).
- [ ] Preview extensions/cron/webhooks/triggers inspected; cron + worker
      calls disabled or preview-scoped; `pipeline_settings.worker_token`
      is preview-only (name check only).

### B. Restore
- [ ] Backup SHA-256 re-verified; `pg_restore --list` count recorded.
- [ ] Preview restore is selective (public schema + needed extensions only;
      never auth/storage/realtime/vault/platform schemas).
- [ ] Row counts match backup ± explicitly documented drift (baseline:
      pincodes 385, mca 255212, estates 2677, roofs 67370, leads 478497,
      places checks 12359, lead_roofs 5431, solar 1343, reviews 65,
      imagery 2751, queue 3, settings 1, members 1, orgs/subs/reqs 0).
- [ ] `members` admin row preserved with `org_id NULL`.

### C. Schema reconciliation (before authoring 08)
- [ ] Live-vs-repo diff for every table in §B; coordinate columns are
      `double precision` (07's `numeric` is wrong — do not copy).
- [ ] `sc_poke_worker()` body rewritten to the preview URL or cron dropped.
- [ ] Dashboard-only objects (`app_leads`, `pincode_stats` + unique index,
      `refresh_pincode_stats()`, `app_accounts_subscriptions_stats`)
      captured verbatim into migration 08.

### D. Auth + first login
- [ ] OTP sign-in works on preview; failed links land on `/login?e=auth`
      with the expired-link notice.
- [ ] Double-submit first login creates exactly one member row (or the
      race is recorded as a known limitation per the code NOTE).

### E. Cross-tenant matrix (20/20 required)
Roles: anon, buyer-no-seat, buyer-with-seat, other-org buyer, admin.
Surfaces: `GET /api/export?pincode=`, `/p/[pin]`, `/leads/[id]`, direct
anon-key read of another org's rows. Expect 403/LOCKED/empty everywhere
except own-seat 200 and admin 200. Direct-DB-as-postgres checks do NOT
prove RLS — test through the app + anon key paths.

### F. Product regression
- [ ] Explorer loads 385 pincodes; pack page + 3-lead preview render.
- [ ] Reserve writes `reservation_requests`; status visible on `/account`.
- [ ] CSV keeps the exact 18-column shape + injection guard, no Google
      name/address/place_id; same gate as the UI; 2000-row cap intact.
- [ ] Pipeline panel loads, queue/retry/cancel/cap actions stay admin-only.

### G. Worker isolation
- [ ] No preview job can reach `ocxlnsubntsrmexxpqwr`; no production
      token present in preview (name checks only).

### Rollback criteria
Any matrix leak, count mismatch beyond documented drift, unexpected
schema/data divergence, external call to production, or destructive
migration behavior → stop, keep preview as evidence, re-point nothing
(production was never touched), report before any retry.
