# CRM_IMPLEMENTATION_PLAN — SolarCircle 1.0 EPC CRM (M2)

Branch: `harden/p1-critical-fixes` (HEAD `1a9fb79` + uncommitted P1 fixes; this plan changes nothing).
Constraints honored: no SQL applied, no config/deployment/commit; the four untracked CRM paths (`supabase/sql/09_crm_foundation.sql`, `supabase/sql/09_crm_rollback.sql`, `supabase/verify/09_verify_crm.sql`, `supabase/review/`) are referenced, never edited; production and preview configs untouched.

## 1. Reusable functionality (do not rebuild)

- Org/member/seat models: `organizations`, `members` (roles `owner`/`admin`/`buyer` in [authz-pure.ts](lib/authz-pure.ts:17); platform admin = unlinked `admin` row or `ADMIN_EMAILS` in [viewer.ts](lib/viewer.ts:84)), `subscriptions`, `reservation_requests`.
- Authorization: `requirePlatformAdmin`, `requireOrgRole`/`requireOrgMember`, `getOrgMembership`, `canSeePincode` ([authz.ts](lib/authz.ts), [viewer.ts](lib/viewer.ts)); link/transfer guards `memberLinkDecision`/`transferDecision` + `transferMember` ([actions.ts](app/admin/actions.ts)).
- Audit: best-effort `audit(action, { orgId, target, detail })` → `audit_log` ([authz.ts](lib/authz.ts:62)).
- Global intel reads: `pincodeLeads`, `lead`, `pincodeRoofs`, `verifications` ([data.ts](lib/data.ts)); seat-gated pages + `StatusPage` locked pattern ([page.tsx](app/p/%5Bpincode%5D/page.tsx:80), [StatusPage.tsx](components/StatusPage.tsx)).
- Data pipeline vocabulary: `STAGE_ORDER`/`STAGE_LABEL` ([pipeline-stages.ts](lib/pipeline-stages.ts)) describes the *ingestion* pipeline — the CRM *sales* pipeline is the separate `crm_leads.stage` enum below; never conflate them in UI copy.
- UI kit: `stack-t` tables, `badge`, `skel` loaders, `ConfirmButton`, `ReserveForm` validation pattern, `Nav` active-section pattern ([Nav.tsx](components/Nav.tsx:7)).

## 2. Database architecture (09 as authored — no new tables)

`09_crm_foundation.sql` already defines the domain; M2 reuses it verbatim:

- `contacts` (org-owned people; raw phone/email + generated `phone_norm`/`email_norm` for advisory dedupe only; no identity uniqueness; human-confirmed merge via `crm_merge_contacts`).
- `opportunities` (org-owned saved facilities; `facility_lead_id → msme_leads ON DELETE RESTRICT` — read-only corpus reference, repeatable across EPCs; `snapshot jsonb` freezes facility data at save time so global updates never rewrite org history; one active row per `(org_id, facility_lead_id)`).
- `crm_leads` (sales relationship; stages `new→contacted→qualified→proposal→negotiation→won/lost`; `won` reachable ONLY via `crm_convert_lead_to_project`; one active lead per opportunity; `owner_id` = assignee validated against `members`).
- `crm_activities` (single timeline: `note/call/visit/whatsapp/stage_change/followup`; exactly one parent via `single_parent_check`; **tasks and follow-ups are `followup`-type activities with `due_at`/`done_at`** using `crm_activities_due_open_idx` — no separate tasks table, no duplicate model).
- `projects` (referential home for conversions; `RESTRICT` provenance; repeat business via explicit `p_confirm_repeat`).
- Ownership: every row carries `org_id → organizations RESTRICT`; soft-delete via `archived_at` (partial uniques ignore archived rows); RLS SELECT-only per-org policies, no write/anon/`USING(true)` policies; RPCs SECURITY INVOKER, `search_path=''`, `service_role`-only, with in-function `p_org_id` re-checks + row locks + idempotency replay.

## 3. Schema changes required (operator-applied, preview-first — none in M2 code)

Migration order: (0) version missing `app_leads`/`pincode_stats` DDL (rebuild blocker, pre-existing); (1) 08 (establishes `members.user_id` uniqueness that 09's preconditions demand); (2) 09 (precondition-checks 08 + corpus, then tables/indexes/RLS/RPCs); (3) 10 (seat/member-identity backstops; safe no-op where 08 already constrained); (4) 11 (throttle RPC). Verify with `09_verify_crm.sql` + a new `supabase/verify/10_crm_rls_matrix.sql` (cross-org fixtures, §7). Rollback: existing manual-only `09_crm_rollback.sql`; 08/10/11 roll back via `DROP INDEX`/`DROP FUNCTION` notes recorded at apply time. No M2 step invents tables or alters 09.

## 4. API / server-action design (service-role path, `requireOrgRole` first)

New `app/crm/actions.ts` (platform pattern mirrors `app/admin/actions.ts`): `saveOpportunity` (insert from `facility_lead_id` + snapshot built server-side from `app_leads` — no client-supplied facility data, killing duplicate entry), `convertOpportunity` (→ `crm_convert_opportunity` RPC), `setLeadStage` (RPC-adjacent update + `stage_change` activity in one action), `assignLead` (owner must be org member — unauthorized assignment denied), `logActivity`/`scheduleFollowup`, `createContact`/`mergeContacts`, `convertToProject` (explicit repeat-confirm flag), `archiveLead/Contact/Opportunity`. Every action: validate uuids/enums via `authz-pure`, `requireOrgRole(orgId, …)`, service-role write, `audit()` with org + target, `revalidatePath`. Reads reuse `db()` + org-scoped `eq('org_id', …)` filters; UI hiding never substitutes for these gates.

## 5. UI route structure (extends existing kit, minimal nav)

- `/crm` — org pipeline overview: follow-up-due list (`due open` index), stage counts, recent activities. Entry point for non-technical staff.
- `/crm/leads` — filterable lead table (reuse `Explorer`-style filters + `stack-t`); row links to detail.
- `/crm/leads/[id]` — lead header (stage, owner, value, dates) + timeline (activities) + log-activity / schedule-follow-up forms + stage-advance + convert-to-project (`ConfirmButton`, repeat-confirm dialog).
- `/crm/pipeline` — kanban by `crm_leads.stage` (server-rendered columns; counts from `crm_leads_org_stage_idx`).
- `/crm/contacts` — contact list + merge UI (survivor/duplicate pickers, human-confirmed).
- `/crm/tasks` — open follow-ups across leads/opps (no new model — query view over `crm_activities`).
- `/crm/activities` — org-wide timeline.
- Discovery integration: "Add to CRM" button on `/p/[pincode]` lead rows and `/leads/[id]` (subscriber-only; pre-fills from global snapshot — zero re-typing). Nav: one `CRM` link for signed-in members (extends [Nav.tsx](components/Nav.tsx:17) pattern).

## 6. Authorization matrix

| Action | Owner | Org admin | Buyer | Platform admin | Other org |
|---|---|---|---|---|---|
| Read own-org CRM | allow | allow | allow | allow (via gate) | deny |
| Save/qualify/assign/activity/follow-up | allow | allow | allow* | deny (not org-scoped) | deny |
| Archive lead/contact/opp | allow | allow | deny | deny | deny |
| Merge contacts | allow | allow | deny | deny | deny |
| Convert to project | allow | allow | deny | deny | deny |
| Transfer member (existing) | — | — | — | allow w/ source+dest audit | n/a |

*Buyers act on assigned work, never restructure it. Platform admins never touch org CRM rows directly (service-role only through org-gated actions). Assignment target must satisfy `members.user_id ∈ org_id` (RPC enforces; action pre-checks). Org transfer uses existing `transferMember` (source+dest audit).

## 7. Testing strategy

- Pure: extend `lib/__tests__/` (stage-transition guards, assignment validation, idempotency-key builders, follow-up-due filters) — same runner, no DB.
- DB verification: `09_verify_crm.sql` post-apply + new `10_crm_rls_matrix.sql` (10-case style of `08_rls_matrix.sql`): cross-org read/write denial, anon denial, wrong-org RPC rejection, owner-assignment rejection, idempotent replay convergence, archived-row invisibility.
- Workflow: service-role integration tests per slice (save→convert→qualify→assign→activity→follow-up→proposal→won/project; lost path) asserting stage/activity/audit rows.
- Tenant isolation: every slice ships a cross-org negative test; RLS policies are defense-in-depth — service-role tests assert the *action* denies.
- Rollback drill on preview: apply 09 → verify → run `09_crm_rollback.sql` → re-verify absence, before any slice lands.

## 8. Phased slices (each independently testable, in order)

1. S1 Foundation apply+verify (operator): order §3, verify scripts green, rollback drilled.
2. S2 Save-to-CRM: `saveOpportunity` + `/crm` list from snapshot (no manual entry).
3. S3 Lead pipeline: `convertOpportunity` + stages + `/crm/pipeline` + detail page.
4. S4 Assignment + activities: owner validation + timeline + follow-ups + `/crm/tasks`, `/crm/activities`.
5. S5 Contacts: CRUD + dedupe hints + merge + `/crm/contacts`.
6. S6 Convert-to-project: repeat-confirm + `/crm/leads/[id]` project panel (table exists; UI read-only list only).
7. S7 Polish: nav, empty/loading/error states, mobile pass, demo-data labeling.

## 9. Acceptance criteria

Each slice: pure tests + workflow/integration test + cross-org negative test green; `typecheck`, `npm test`, `next build` green; no new table or 09 edit; every mutation audited; demo flow (discovery→save→qualify→assign→contact→activity→follow-up→proposal→won) traversable on preview with fixture org, zero duplicate typing. Non-goals: WhatsApp intake, proposal document generation, interactive sizing, org management changes.
