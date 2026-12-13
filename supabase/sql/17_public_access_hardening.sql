-- ============================================================================
-- 17_public_access_hardening.sql: close direct API access the site does not use.
-- Status: AUTHORED, NOT APPLIED. Undo with 17_rollback.sql.
--
-- The app reads all lead data on the server with the secret key. Signed-in people
-- read only the tenant and CRM tables (RLS policies in 08, 09 and 16), which this
-- file leaves alone.
--  1. pincode_stats is a materialized view, so RLS cannot protect it: today anyone
--     with the publishable key (it is in the site's JavaScript) can read every
--     pincode's list price from the REST API.
--  2. Lead, roof, Google and pipeline tables are protected by RLS alone. Removing
--     the table grants means one RLS mistake no longer exposes the product.
--  3. The membership helpers have no use for signed-out callers.
-- ============================================================================
BEGIN;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pincode_stats','app_leads','lead_cards','lead_roof_all','google_checks_due','roof_image_current',
    'roof_imagery_timeline','roof_solar_retention','msme_leads','mca_companies','pincodes','roofs','lead_roofs','lead_roof_links',
    'google_place_checks','solar_insights','visual_reviews','imagery_records','industrial_estates','roof_footprints','roof_sources',
    'roof_images','roof_detections','roof_ingest_tasks','udyam_raw','nic_power','trial_shares','audit_log','lead_verifications',
    'apollo_companies','apollo_contacts','pipeline_queue','pipeline_jobs','pipeline_runs','pipeline_settings','api_caps','api_usage','rate_limits']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.is_org_member(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_org_role(uuid, text[]) FROM PUBLIC, anon;

COMMIT;

-- Check: both must be false.
SELECT has_table_privilege('anon', 'public.pincode_stats', 'select') AS anon_prices,
       has_table_privilege('authenticated', 'public.msme_leads', 'select') AS member_leads;
