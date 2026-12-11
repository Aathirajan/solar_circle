# SECURITY_AUDIT

Scope: read-only, no secret values printed, no writes. Branch `phase0` @ `1a9fb79`.

## Posture (verified good)

- No IDOR: lead pages re-resolve pincode server-side via service role ([page.tsx](app/leads/%5Bid%5D/page.tsx:26), [actions.ts](app/leads/%5Bid%5D/actions.ts:18), [route.ts](app/api/export/route.ts:10), [page.tsx](app/p/%5Bpincode%5D/page.tsx:37)).
- Roles sound: platform admin = unlinked admin row OR `ADMIN_EMAILS` ([authz.ts](lib/authz.ts:16), [viewer.ts](lib/viewer.ts:84)); org roles owner/admin/buyer ([authz-pure.ts](lib/authz-pure.ts:17)); invite owner-only with role whitelist ([actions.ts](app/account/actions.ts:20)).
- Injection/XSS: parameterized Supabase client only; validators applied; `encodeURIComponent` in [verify-links.ts](lib/verify-links.ts:8); CSV formula-prefix in [route.ts](app/api/export/route.ts:5); zero `dangerouslySetInnerHTML`/`eval` hits.
- Secrets: key-shape guards ([keys.ts](lib/supabase/keys.ts:19)), browser publishable-only, service-role `server-only` ([admin.ts](lib/supabase/admin.ts:7)); worker token gate 403 ([index.ts](supabase/functions/pipeline-worker/index.ts:232)); `robots` blocks /admin /account /api, lead pages noindex.

## Findings

### SEC-01 [P0] Isolation rests solely on app service-role layer
- Files: [08_platform_auth_foundation.sql](supabase/sql/08_platform_auth_foundation.sql:3), [09_crm_foundation.sql](supabase/sql/09_crm_foundation.sql:3), [07_schema_snapshot.sql](supabase/sql/07_schema_snapshot.sql:6).
- Evidence: RLS enabled with no tenant policies; `db()` bypasses RLS; live views/grants unversioned and unverified.
- Impact: any missing `canSeePincode`/`requireOrgRole` check = cross-tenant read/write.
- Fix/verify: as CB-01.

### SEC-02 [P1] Unthrottled export + spoofable reserve throttle + unthrottled OTP
- Files: [route.ts](app/api/export/route.ts:7), [actions.ts](app/p/%5Bpincode%5D/actions.ts:10), [page.tsx](app/login/page.tsx:18).
- Fix: export per-user cap, atomic reserve counter on trusted IP, OTP send throttle. Verify: abuse probes 429.

### SEC-03 [P1] Silent cross-org move in `addMember`
- File: [actions.ts](app/admin/actions.ts:16). Fix/verify: as CB-06.

### SEC-04 [P2] Middleware enforces nothing (refresh-only)
- File: [middleware.ts](middleware.ts:5). Safe today (each page checks: [page.tsx](app/admin/page.tsx:13), [page.tsx](app/account/page.tsx:11)) but fail-open for future routes. Fix: default-deny matcher or route-group guard test. Verify: unauthed fetch of new route redirects.

### SEC-05 [P2] Tokenless signout POST (logout-CSRF, low impact)
- File: [route.ts](app/auth/signout/route.ts:3). Fix: same-origin + redirect check. Verify: cross-origin POST does not log out.

### SEC-06 [P3] Publishable key value committed in `.env.example`
- File: `.env.example`. Impact: low (publishable by design) but invites key confusion. Fix: replace with placeholder. Verify: grep finds no `sb_publishable_` value.
