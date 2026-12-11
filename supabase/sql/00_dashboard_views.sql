-- ============================================================================
-- 00_dashboard_views.sql — versioned copy of dashboard-only objects.
-- Status: AUTHORED, NOT APPLIED. Preview-first; never against production.
--
-- Source: recovered read-only from preview ref sdqviulivyswrasldkgs
-- (pg_get_viewdef / pg_get_functiondef / pg_indexes / pg_class ACLs).
-- No definition was reconstructed or simplified; see recovery report.
--
-- Deployment scenario: FRESH DATABASE REBUILDS ONLY. The shared preview
-- already contains every object below, so there is nothing to gain by
-- running this there (all statements are idempotent, but a rebuild-only
-- migration must still never be executed against production). Run ONLY
-- against a disposable project or a fresh rebuild, never production.
-- Preview verification of each definition against the live catalog is
-- still required before S1 (contract blocker B1).
--
-- Intended owner: postgres (matches preview; the applying role in the
-- Supabase dashboard IS postgres, so the ALTER statements below are
-- no-ops there and pin ownership explicitly elsewhere).
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. app_leads — verified-lead detail view (VA/VB only). security_invoker
--    is preserved exactly: the view runs with the caller's RLS context,
--    which is why anonymous reads stay safe only through the app's
--    subscriber gates (lib/data.ts + canSeePincode), never by direct query.
-- --------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.app_leads WITH (security_invoker = true) AS
 SELECT l.lead_id,
    l.enterprise_name,
    l.pincode,
    l.corporation,
    l.district,
    l.activity,
    l.nic_code,
    l.address,
    l.udyam_registered_on,
    l.verified_grade,
    l.verified_score,
    l.verify_level,
    l.flags,
    l.addr_estate_word,
    m.cin AS mca_cin,
    m.name AS mca_name,
    m.status AS mca_status,
    m.paidup_lakh,
    m.incorporated_on,
    m.registered_address AS mca_address,
    e.name AS industrial_estate,
    g.match AS google_match,
    g.business_status AS google_status,
    g.primary_type AS google_type,
    g.place_id,
    g.checked_on AS google_checked_on,
    g.refresh_by AS google_refresh_by,
    lr.roof_id,
    lr.how_matched AS roof_how,
    lr.distance_m AS roof_distance_m,
    lr.shared_by AS roof_shared_by,
    lr.planning_kwp,
    r.lat AS roof_lat,
    r.lng AS roof_lng,
    r.area_sqft AS roof_sqft,
    r.est_kwp AS roof_est_kwp,
    r.industrial_estate AS roof_zone,
    s.imagery_date AS solar_imagery,
    s.roof_area_m2 AS solar_roof_m2,
    s.max_kwp AS solar_max_kwp,
    s.kwh_ac_year_est,
    s.sunshine_hours,
    s.note AS solar_note,
    v.grade AS satellite_grade,
    v.existing_solar,
    v.building_seen,
    v.note AS satellite_note,
    v.reviewed_on
   FROM msme_leads l
     LEFT JOIN mca_companies m ON m.cin = l.mca_cin
     LEFT JOIN industrial_estates e ON e.osm_id = l.estate_osm_id
     LEFT JOIN google_place_checks g ON g.lead_id = l.lead_id
     LEFT JOIN lead_roofs lr ON lr.lead_id = l.lead_id
     LEFT JOIN roofs r ON r.roof_id = lr.roof_id
     LEFT JOIN solar_insights s ON s.roof_id = lr.roof_id
     LEFT JOIN visual_reviews v ON v.roof_id = lr.roof_id
  WHERE l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text]);

-- --------------------------------------------------------------------------
-- 2. pincode_stats — MATERIALIZED pincode aggregates. Materialized (not a
--    plain view) because the homepage and every pincode page read it on
--    every render; it is refreshed by refresh_pincode_stats(), which the
--    pipeline worker calls at its stats stage (no cron entry refreshes it).
-- --------------------------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS public.pincode_stats AS
 WITH l AS (
         SELECT l_1.pincode,
            l_1.verified_grade,
            l_1.mca_cin,
            m.status AS mca_status,
            g.match AS gmatch,
            g.business_status,
            lr.planning_kwp,
            r.area_sqft,
            s.kwh_ac_year_est,
            s.imagery_date,
            v.grade AS vis
           FROM msme_leads l_1
             LEFT JOIN mca_companies m ON m.cin = l_1.mca_cin
             LEFT JOIN google_place_checks g USING (lead_id)
             LEFT JOIN lead_roofs lr USING (lead_id)
             LEFT JOIN roofs r ON r.roof_id = lr.roof_id
             LEFT JOIN solar_insights s ON s.roof_id = lr.roof_id
             LEFT JOIN visual_reviews v ON v.roof_id = lr.roof_id
        )
 SELECT p.pincode,
    p.corporation,
    p.post_offices,
    p.lat,
    p.lng,
    p.tier,
    p.price_exclusive,
    p.price_shared,
    p.est_mwp_roofs,
    p.pricing_note,
    count(l.*) AS manufacturers,
    count(*) FILTER (WHERE l.verified_grade = 'VA'::text) AS va,
    count(*) FILTER (WHERE l.verified_grade = 'VB'::text) AS vb,
    count(*) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND l.mca_status = 'Active'::text) AS mca_active,
    count(*) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND l.gmatch ~~ 'found%'::text AND COALESCE(l.business_status, ''::text) <> 'CLOSED_PERMANENTLY'::text) AS google_open,
    count(*) FILTER (WHERE l.verified_grade = ANY (ARRAY['X'::text, 'XG'::text])) AS closed_removed,
    count(*) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND l.gmatch ~~ 'found%'::text AND l.area_sqft >= 10000) AS roofs_10k,
    COALESCE(round(sum(l.planning_kwp) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND l.gmatch ~~ 'found%'::text AND l.area_sqft >= 10000)), 0::numeric) AS planning_kwp,
    COALESCE(sum(l.kwh_ac_year_est) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND l.gmatch ~~ 'found%'::text AND l.area_sqft >= 10000), 0::numeric) AS kwh_year,
    count(*) FILTER (WHERE (l.verified_grade = ANY (ARRAY['VA'::text, 'VB'::text])) AND (l.vis = ANY (ARRAY['Prime'::text, 'Good'::text]))) AS prime_good_roofs,
    count(*) FILTER (WHERE l.vis = 'Already solar'::text) AS already_solar,
    min(l.imagery_date) AS img_oldest,
    max(l.imagery_date) AS img_newest
   FROM pincodes p
     LEFT JOIN l ON l.pincode = p.pincode
  GROUP BY p.pincode;

-- Unique index: REQUIRED for REFRESH MATERIALIZED VIEW CONCURRENTLY.
-- Without a unique index covering a row, CONCURRENTLY is rejected and a
-- full refresh would take an exclusive lock, blocking every homepage and
-- pincode-page read for the duration of the rebuild.
CREATE UNIQUE INDEX IF NOT EXISTS pincode_stats_pk ON public.pincode_stats USING btree (pincode);

-- --------------------------------------------------------------------------
-- 3. refresh_pincode_stats() — exact recovered body. SECURITY DEFINER so
--    the pipeline worker (service_role) can refresh without holding table
--    privileges; empty search_path + 120s statement timeout preserved.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_pincode_stats()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '120s'
AS $function$ refresh materialized view concurrently public.pincode_stats $function$;

-- --------------------------------------------------------------------------
-- 4. Ownership + privileges. Recovered preview ACLs reproduced exactly:
--    all four roles hold ALL on both relations; EXECUTE on the function is
--    held by postgres + service_role only. The explicit REVOKEs below are
--    no-ops against that ACL (PUBLIC/anon/authenticated hold no EXECUTE on
--    the function today) — they are hardening, not changes. Nothing is
--    silently expanded: no grant here exceeds the recovered preview ACL.
--    Justification per grant: anon SELECT on pincode_stats serves anonymous
--    discovery (homepage aggregates render signed-out — observed live);
--    authenticated SELECT serves signed-in reads through security_invoker
--    views; service_role ALL preserves the existing server data path
--    (lib/data.ts reads via service_role). Narrowing any of these would
--    break the app and is a separate, explicitly approved decision — not
--    part of this versioning migration.
-- --------------------------------------------------------------------------
ALTER VIEW public.app_leads OWNER TO postgres;
ALTER MATERIALIZED VIEW public.pincode_stats OWNER TO postgres;
ALTER FUNCTION public.refresh_pincode_stats() OWNER TO postgres;

REVOKE ALL ON public.app_leads FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON public.app_leads TO anon, authenticated, service_role;

REVOKE ALL ON public.pincode_stats FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON public.pincode_stats TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.refresh_pincode_stats() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_pincode_stats() TO service_role;
