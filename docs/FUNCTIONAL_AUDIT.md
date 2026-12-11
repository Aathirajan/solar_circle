# FUNCTIONAL_AUDIT (code-traced, not click-verified; live DB not touched)

## Working (7/16)
- F-01 Auth: OTP magic link [page.tsx](app/login/page.tsx:18) → [route.ts](app/auth/callback/route.ts:12) → signout [route.ts](app/auth/signout/route.ts:4); first-login auto-provision [viewer.ts](lib/viewer.ts:62). Live delivery not verifiable read-only.
- F-02 Org creation: [page.tsx](app/onboarding/page.tsx:20) + [actions.ts](app/onboarding/actions.ts:17) with orphan rollback.
- F-03 Membership/invites: [actions.ts](app/account/actions.ts:19) + [actions.ts](app/admin/actions.ts:16); team list [page.tsx](app/account/page.tsx:36).
- F-04 EPC dashboard = `/account`: [page.tsx](app/account/page.tsx:12) seats/requests/team + CSV link. No separate /dashboard route.
- F-05 Discovery: [page.tsx](app/page.tsx:9) + [Explorer.tsx](components/Explorer.tsx:20) filters + [data.ts](lib/data.ts:31).
- F-06 Facility intel: gated leads+roofs [page.tsx](app/p/%5Bpincode%5D/page.tsx:37) + lead panels [page.tsx](app/leads/%5Bid%5D/page.tsx:63) + [verify-links.ts](lib/verify-links.ts:19); seat gate [viewer.ts](lib/viewer.ts:129).
- F-07 Admin: gate [page.tsx](app/admin/page.tsx:15) + triage/seats [actions.ts](app/admin/actions.ts:9) + pipeline [pipeline-actions.ts](app/admin/pipeline-actions.ts:12) + [PipelinePanel.tsx](components/PipelinePanel.tsx:36).

## Partial (6/16)
- F-08 [P1] Lead CRUD reads-only: reads via [data.ts](lib/data.ts:41); writes only reservations ([actions.ts](app/p/%5Bpincode%5D/actions.ts:35)) + verifications ([actions.ts](app/leads/%5Bid%5D/actions.ts:25)). No lead create/edit/delete. Do not demo edits.
- F-09 [P2] Qualification advisory-only: grade/score displayed ([page.tsx](app/p/%5Bpincode%5D/page.tsx:72), [page.tsx](app/leads/%5Bid%5D/page.tsx:49)), no stage-change action. Do not demo staging.
- F-10 [P2] Engineering display-only: planning kWp/kWh + method note ([page.tsx](app/p/%5Bpincode%5D/page.tsx:47)), no sizing tool. Do not demo calculator.
- F-11 [P2] System config = pipeline caps only ([PipelinePanel.tsx](components/PipelinePanel.tsx:36)). No general settings surface.
- F-12 [P1] Commercial = CSV only ([route.ts](app/api/export/route.ts:7)). No proposal/quote docs. Demo CSV only with seeded subscriber.
- F-13 [P2] Settings = view team + invite ([page.tsx](app/account/page.tsx:34)); no org edit/member-remove/role-change/self-serve seats.

## Not implemented (3/16)
- F-14 [P2] WhatsApp intake: zero app hits; enum value only in unapplied [09_crm_foundation.sql](supabase/sql/09_crm_foundation.sql:235). Must not demo.
- F-15 [P1] Project creation: RPC authored [09_crm_foundation.sql](supabase/sql/09_crm_foundation.sql:383), no caller. Must not demo.
- F-16 [P1] Project management: tables only in 09 (:250-311); no `/projects` route. Must not demo.

Unresolved: 05/06 applied-state, `ADMIN_EMAILS`, OTP delivery — needs live check.
