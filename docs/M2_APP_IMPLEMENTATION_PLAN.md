# M2 App Implementation Plan — S2–S6 (starts ONLY after S1 green)

Gate: S1 (disposable-project apply + `09_verify` + `12_verify` + RLS matrix + rollback drill) must be fully green before any slice below starts. No broad UI work before database verification passes.

Status after orchestrated implementation: `app/crm/actions.ts` (FULL RPC wrapper set for all 12+3 RPCs with owner/admin gates, session-only actor, fail-closed + generic-mapped RPC errors, required idempotency key, convert gate) + `app/crm/page.tsx` overview + 22 app files (pipeline, leads, lead detail with integrated ConvertToProjectButton, tasks, activities, contacts, ui kit, Nav CRM link) + `lib/crm-input.ts` parsers + `convertLeadGate` are green (118 tests, typecheck, build). Post-integration hardening applied by orchestrator: won-terminal + lost-reopen-only guards in `crm_set_stage`, idempotent archive, P2 fixes. Full DB-backed verification (S1) remains the gate for production use.

## Slice order and ownership

- S2 Save-to-CRM: `app/crm/actions.ts` (`saveOpportunity` only) + `app/crm/page.tsx` (org list from `opportunities` via authenticated client) + Add-to-CRM buttons on `app/p/[pincode]/page.tsx` lead rows and `app/leads/[id]/page.tsx` (subscriber-only, pre-filled from server snapshot — zero manual entry). Owner: server actions.
- S3 Lead pipeline: `crm_convertOpportunity` action + `app/crm/pipeline/page.tsx` (server-rendered columns from `crm_leads_org_stage_idx`) + `app/crm/leads/[id]/page.tsx` (header, timeline, stage-advance via `crm_set_stage`). Owner: server actions + pages.
- S4 Assignment + activities: `crm_assign_lead`, `crm_log_activity`/`scheduleFollowup`, `app/crm/tasks/page.tsx` (due-open followups), `app/crm/activities/page.tsx` (org timeline). Owner: server actions.
- S5 Contacts: `crm_create_contact`, `crm_link_contact`, `crm_merge_contacts` wrapper, `app/crm/contacts/page.tsx` (picker + inline create + merge UI, human-confirmed). Owner: server actions.
- S6 Convert-to-project: `crm_convert_lead_to_project` wrapper with explicit repeat-confirm dialog (`ConfirmButton`), project read-only panel on lead page. Owner: server actions.
- S7 Polish (after S2–S6 green): `Nav` CRM link, empty/loading/error states, mobile pass, illustrative-vs-verified labeling.

## Action boundaries (hard rules)

- Every mutation goes through `app/crm/actions.ts` → `requireOrgRole` → session actor id from `getViewer()` (never `FormData`) → service-role RPC. No direct table writes from actions, ever.
- Every CRM read uses the authenticated user client (RLS-enforced); `db()` service-role reads are forbidden for CRM tables (REVOKE ALL makes this structural).
- `lib/authz-pure.ts` gains additive-only validators: stage-transition table mirror, actor/assignee shape checks. `lib/crm-stages.ts` holds the UI label map; transition truth lives in `crm_set_stage`.
- Buyer scoping is enforced in-RPC; actions additionally pre-check `owner_id = self` for buyer flows and surface friendly errors.

## Tests

- Unit (`lib/__tests__/crm-stages.test.ts`, `crm-actor.test.ts`): transition matrix incl. forward-only buyer rule, `won`/`lost` gating, actor-id passthrough, fail-closed without session, no actor field read.
- DB (disposable project): `10_crm_rls_matrix.sql`, `11_crm_workflow.sql`, `12_verify_crm.sql` per slice as applicable; cross-tenant negative tests mandatory per slice.
- No slice is done while any of these is red: new tests, full `npm test`, `typecheck`, `next build`.

## Explicit non-starts

No `app/crm/**` routes beyond the slice in progress; no proposal documents, WhatsApp intake, sizing calculator, or org-management changes; no production or preview application until the operator authorizes post-expo.
