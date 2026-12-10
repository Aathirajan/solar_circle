# M2 Implementation Checklist — disposable-project workspace ready

Branch: `harden/p1-critical-fixes` @ `1a9fb79`. No database contacted for this checklist. Nothing applied, committed, or pushed.

## 1. Workspace inventory (verified this session)

Tracked modifications, all preserved (10 files, +196/−40 — P1 hardening + expo UI):
`.github/workflows/ci.yml`, `app/admin/actions.ts`, `app/api/export/route.ts`, `app/globals.css`, `app/p/[pincode]/actions.ts`, `components/Explorer.tsx`, `components/PinMap.tsx`, `lib/authz-pure.ts`, `lib/authz.ts`, `lib/viewer.ts`.

Untracked, all preserved: 16 audit/plan/contract/report docs, `lib/export-policy.ts`, `lib/rate-limit.ts`, 4 new `lib/__tests__/*`, `supabase/demo/`, `supabase/review/`, `supabase/sql/{00_dashboard_views,00_rollback,09_crm_foundation,09_crm_rollback,10_seat_identity,11_rate_limit_rpc}.sql`, `supabase/verify/{00_verify_dashboard_views,09_verify_crm}.sql`.

09 originals untouched (SHA-256 re-verified this turn against the M1 review bundle — match).

## 2. Authoring checklist (in order, disposable project only)

- [ ] `supabase/sql/12_crm_mutations.sql` — `crm_owner NOLOGIN` role; ownership transfer of 5 CRM tables; REVOKE ALL FROM service_role (incl. SELECT); 7 RPCs as DEFINER/`search_path=''`/service_role-only EXECUTE; 09 three re-deployed identical-body as DEFINER owned by `crm_owner`; `crm_save_opportunity` (server-derived snapshot, buyer self-assign rule); `crm_set_stage` (transition table + forward-only buyer rule + `won` rejection); `crm_assign_lead`, `crm_log_activity` (incl. opportunity-lead resolution), `crm_link_contact`, `crm_archive_record`, `crm_create_contact`.
- [ ] `supabase/sql/09b_crm_functions.v1.sql` — frozen verbatim copies of `crm_convert_opportunity`, `crm_convert_lead_to_project`, `crm_merge_contacts` (exact 09 bodies/signatures/owner/grants); reference only.
- [ ] `supabase/sql/08_rollback.sql`, `10_rollback.sql`, `11_rollback.sql`, `12_rollback.sql` — reverse-order drops; 12 restores frozen 09b bodies + ownership + grants, drops `crm_owner` last.
- [ ] `supabase/verify/12_verify_crm.sql` — DEFINER set/`crm_owner`/search_path/grants; **authenticated SELECT on all five CRM tables asserted**; effective-privilege `has_table_privilege` denials for service_role; won-invariant `= 0`; won-bypass attempts denied (42501).
- [ ] `supabase/verify/10_crm_rls_matrix.sql` — cross-org read/write denial via user JWTs AND service_role 42501; anon denial; wrong-org RPC rejection; non-member assignment rejection; buyer-foreign-lead denial; replay convergence; archived invisibility.
- [ ] `supabase/verify/11_crm_workflow.sql` — end-to-end save→convert→qualify→assign→activity→follow-up→proposal→won/project, lost path, twin-request concurrency, buyer-denial, won-invariant, EXCEPTION-path replay.
- [ ] `app/crm/**` slices S2–S6 (`page`, `actions.ts` colocated, `leads/`, `leads/[id]/`, `pipeline/`, `contacts/`, `tasks/`, `activities/`) + `lib/crm-stages.ts` + `lib/__tests__/crm-stages.test.ts`, `crm-actor.test.ts`; Nav + pincode/lead Add-to-CRM buttons; additive `authz-pure` validators only.

## 3. Test plan (mandatory gates per slice)

Privilege escalation (direct writes denied pre/post RPC), cross-tenant access (JWT RLS + service_role 42501), unauthorized actor (foreign/non-member/buyer-out-of-scope rejected; email from `members` row), won-lead invariants (no direct `won`; convert-only path; replay convergence), idempotency, twin-request races, archived invisibility. Unit (mocked session passthrough, fail-closed, no actor field) + SQL verify + workflow integration. `typecheck`/`npm test`/`next build` green per slice.

## 4. Isolated environment requirements (no secrets in chat or repo)

Operator creates ONE new Supabase project (free tier, same region as preview) and records, outside the repo:
- project ref + URL (form `https://<new-ref>.supabase.co`; the ref does not exist until the operator creates it — nothing to report yet),
- DB password (dashboard only; SQL editor runs as `postgres`, no local client needed),
- two Auth test users in distinct orgs (created post-08-apply for cross-tenant tests),
- apply order 01→06, `00_*` (+ verify), 08→12 with the §6 sequence; rollback drill before any app slice.
No `.env` changes, no preview/production contact at any point.

## 5. Explicit non-goals for workspace prep

No 09 edits, no migration runs, no dashboard changes, no commits/pushes, no P1/expo overwrites. 09 + verify + review bundle stay byte-identical (hashes on record).
