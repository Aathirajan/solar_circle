-- ============================================================================
-- 00b_tenant_tables.sql — versioned tenant base tables (organizations,
-- members, subscriptions, reservation_requests).
-- Status: AUTHORED, NOT APPLIED. Disposable project first; never shared
-- preview or production without S1 authorization.
--
-- SOURCE: columns and types are copied verbatim from the committed
-- introspection snapshot supabase/sql/07_schema_snapshot.sql
-- (members :75-81, reservation_requests :99-111, organizations :133-139,
-- subscriptions :178-188), which is the ONLY in-repo definition of these
-- tables. No column was added, removed, or retyped.
--
-- DELIBERATE DESIGN DECISIONS (approved, see M2_TENANT_FOUNDATION_RECOVERY):
--  1. Primary keys on the three id-bearing tables only:
--     organizations(id), subscriptions(id), reservation_requests(id).
--     members gets NO pk here: 08_platform_auth_foundation.sql owns
--     members identity end-to-end (it drops any members_user_id_unique,
--     then re-adds it as UNIQUE iff no covering index exists, :130-152).
--     A 00b-side PK or UNIQUE on members.user_id would either be dropped
--     by 08 or create a redundant second index; leaving it to 08 keeps
--     exactly one enforcement point.
--  2. `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` — the app inserts
--     organizations, subscriptions and reservation_requests WITHOUT an id
--     (admin/actions, onboarding/actions, p/[pincode]/actions), so the
--     default is load-bearing. pgcrypto is a Batch-0 prerequisite.
--  3. `created_at timestamptz DEFAULT now()` on all four tables (all four
--     recovered columns are timestamptz; inserts omit the column).
--  4. NO inter-tenant foreign keys (none were ever versioned; 08/09/12
--     function without them; adding unproven RESTRICT constraints could
--     reject the fixture/test rows the verify scripts insert).
--  5. NO extra indexes beyond PKs (09's own indexes, 08's user_id handling,
--     and 10's backstops cover the access paths; more would be speculation).
--  6. GRANT SELECT ON all four tables TO authenticated; GRANT ALL ON all
--     four tables TO service_role; no anon grants (there are no anon RLS
--     policies anywhere in 08/09 by design). RLS enablement and all
--     policies are left entirely to 08 (which runs ALTER TABLE ... ENABLE
--     ROW LEVEL SECURITY itself).
-- RLS posture after this file alone: DISABLED (default). Reads/writes go
-- through service_role exactly as the pre-08 application does today;
-- authenticated-client reads become possible only after 08 enables RLS
-- and installs its policies. Do NOT add policies here.
-- ============================================================================

BEGIN;

-- 0. Preconditions: pgcrypto for gen_random_uuid() (Batch 0), and no
--    conflicting pre-existing tenant tables (fail loudly instead of
--    silently adopting unknown schemas).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    RAISE EXCEPTION 'pgcrypto is not installed: run the Batch-0 extension step first';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('organizations','members','subscriptions','reservation_requests')
  ) THEN
    RAISE EXCEPTION 'tenant tables already exist: 00b is for fresh databases only, reconcile first';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  phone text,
  gstin text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.members (
  user_id uuid,
  org_id uuid,
  email text,
  role text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid,
  pincode text,
  seat text,
  price_monthly integer,
  status text,
  starts_on date,
  ends_on date,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reservation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pincode text,
  seat text,
  company text,
  contact_name text,
  phone text,
  email text,
  message text,
  user_id uuid,
  status text,
  created_at timestamptz DEFAULT now()
);

GRANT SELECT ON public.organizations TO authenticated;
GRANT SELECT ON public.members TO authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT SELECT ON public.reservation_requests TO authenticated;

GRANT ALL ON public.organizations TO service_role;
GRANT ALL ON public.members TO service_role;
GRANT ALL ON public.subscriptions TO service_role;
GRANT ALL ON public.reservation_requests TO service_role;

COMMIT;
