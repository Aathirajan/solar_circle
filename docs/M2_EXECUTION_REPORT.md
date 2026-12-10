# M2 Execution Report — six-agent parallel run (lead-orchestrated)

Branch `harden/p1-critical-fixes` @ `1a9fb79`. No database was contacted by any agent or the lead; no migrations applied; nothing committed, pushed, or deployed.

## Agent outcomes

- **Agent 1 (foundation)** — COMPLETE. Audited 01/03/05/06; resolved the Batch 1A count (**20 tables, not 18** — corrected check uses `= 20`); created `supabase/sql/04_schedule.disposable.sql` (verified byte-identical to `04_schedule.sql` except the two `cron.schedule` lines removed + header). Original 04 untouched. No destructive top-level statements found.
- **Agent 2 (dashboard)** — COMPLETE. PASS on app_leads def + `security_invoker`, matview + unique index + CONCURRENTLY rationale, refresh fn shape/grants, dependency order (00 needs only 01). Two non-blocking notes: (a) verify script doesn't assert function language; (b) `00_rollback.sql` REVOKE without IF EXISTS fails on double-run; (c) apply requires postgres role + PG15+.
- **Agent 3 (CRM foundation)** — COMPLETE with one BLOCKER (F1): `crm_activities` lacks `archived_at` in authored 09 — breaks `09_verify` §2, 09 reruns, 12's guard, and this contract's archive model. 09 hashes verified unchanged (`3ABCDB7D…`, `48AE2F2C…`, `C892A1…` all match). Provided the 08+09 batch order.
- **Agent 4 (security/mutations)** — COMPLETE with two REAL findings, both fixed by the lead this turn: (a) post-lock membership re-validation absent (header claimed it); (b) missing `crm_owner` runtime grants (`SELECT` on `members`/`app_leads`, `USAGE,SELECT` on `audit_log_id_seq`) + RLS bypass requirement. Agent 4 fixed `12_rollback.sql` (deterministic re-apply-09 procedure) and `12_verify` (definer-count fix 11→10, new checks); I verified both edits.
- **Agent 5 (app)** — PARTIAL (S2 slice): created `app/crm/actions.ts` (full RPC wrapper set: save/stage/assign/activity/link/archive/create + convert/merge with owner/admin gates, session-only actor, fail-closed RPC errors), `app/crm/page.tsx` (S2 org overview via authenticated client), `lib/crm-stages.ts`, `lib/__tests__/crm-stages.test.ts`, `lib/__tests__/crm-actor.test.ts` (29 new tests). S3–S7 pages pending. No existing files touched.
- **Agent 6 (QA)** — COMPLETE. PASS: no app code touches CRM tables; export/throttle/authz surfaces clean; isolation model sound post-12. Flags adjudicated below.

## Agent 6 flag adjudication (lead)

1. "00 before 01 cannot apply" — NOT A DEFECT in our plan: our order is 01→00 (dependency documented by Agent 2). No change.
2. "09b not UTF-8" — REFUTED: file is pure ASCII (`--` header, verified byte-identical to 09 source). Agent 6's read tool misreported.
3. 04 prod URL + non-idempotent cron — KNOWN, handled: disposable variant created, original preserved.
4. 09 P0 grant gap — KNOWN, closed by 12 (documented residual for the pre-12 window).
5. Rollback anon over-grant — ASSESSED: matches Supabase default-privilege baseline (proven on preview: anon holds ALL on views); RLS deny-by-default makes anon grants inert. Kept with documented rationale; narrowing is a separate approved decision.
6. 08_rollback members_role_check gap + 10 index-name collision — accepted as documented limitations; 10's `DROP INDEX` concern applies only if the 08 constraint backstop exists under the same name (disposable drill will prove it; matrix updated).

## Lead-executed fixes this turn

- `12_crm_mutations.sql`: `ALTER ROLE crm_owner WITH BYPASSRLS` (idempotent branch), `GRANT SELECT ON members/app_leads`, `GRANT USAGE, SELECT ON audit_log_id_seq`, post-lock membership re-validation in all 7 RPCs with role re-gating.
- New `supabase/sql/09c_crm_activities_archived.sql` + `09c_rollback.sql` (F1 fix; 09 byte-identical).
- Contract updates: D22 (withdrawn trigger), D23 (09c), §6 order/inventory, §8 S1, §9 blockers, §10 manifest (24 created + 4 modified).
