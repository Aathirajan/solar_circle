-- App-table snapshot, introspected from the live Supabase project (2026-12-02)
-- via the PostgREST OpenAPI description, then hand-corrected for column types the
-- API description leaves out (timestamptz, jsonb, postgis geometry).
-- Why: these tables were created by dashboard migrations and never committed, so a
-- fresh project cannot be rebuilt from this repo alone. This file closes that gap.
-- Scope: columns and types. Primary keys, foreign keys, defaults, triggers and
-- row-level-security policies are NOT captured here -- tighten them in the dashboard.
-- Views (app_leads, lead_cards, google_checks_due, pincode_stats) are defined in
-- supabase/sql/01_schema.sql and the app_leads migration, not here.
-- Tables from 05_verifications.sql and 06_rate_limits.sql live in those files.

create table if not exists public.pipeline_jobs (
  id integer,
  pincodes text,
  stage integer,
  created_at timestamptz,
  finished_at timestamptz
);

create table if not exists public.industrial_estates (
  osm_id text,
  name text,
  geom geometry(MultiPolygon,4326),
  centroid geometry(Point,4326),
  source text
);

create table if not exists public.mca_companies (
  cin text,
  name text,
  status text,
  company_class text,
  paidup_lakh numeric,
  incorporated_on date,
  registered_address text,
  registered_pincode text,
  industrial_class text,
  source text,
  pulled_on date,
  name_key text
);

create table if not exists public.nic_power (
  nic2 integer,
  points integer
);

create table if not exists public.pincodes (
  pincode text,
  corporation text,
  post_offices text,
  lat numeric,
  lng numeric,
  how_assigned text,
  tier text,
  price_exclusive integer,
  price_shared integer,
  est_mwp_roofs numeric,
  project_value_cr numeric,
  pricing_note text,
  updated_at timestamptz
);

create table if not exists public.visual_reviews (
  roof_id integer,
  grade text,
  existing_solar text,
  building_seen text,
  note text,
  imagery_source text,
  reviewed_on date,
  reviewer text
);

create table if not exists public.members (
  user_id uuid,
  org_id uuid,
  email text,
  role text,
  created_at timestamptz
);

create table if not exists public.pipeline_queue (
  id bigint,
  pincode text,
  requested_by text,
  status text,
  stage text,
  progress jsonb,
  log text,
  error text,
  locked_until timestamptz,
  created_at timestamptz,
  started_at timestamptz,
  updated_at timestamptz,
  finished_at timestamptz
);

create table if not exists public.reservation_requests (
  id uuid,
  pincode text,
  seat text,
  company text,
  contact_name text,
  phone text,
  email text,
  message text,
  user_id uuid,
  status text,
  created_at timestamptz
);

create table if not exists public.udyam_raw (
  pincode text,
  enterprise_name text,
  registration_date text,
  district text,
  address text,
  activities jsonb,
  fetched_at timestamptz
);

create table if not exists public.pipeline_settings (
  key text,
  value text
);

create table if not exists public.api_caps (
  sku text,
  free_cap integer
);

create table if not exists public.organizations (
  id uuid,
  name text,
  phone text,
  gstin text,
  created_at timestamptz
);

create table if not exists public.solar_insights (
  roof_id integer,
  imagery_date text,
  imagery_quality text,
  roof_area_m2 integer,
  max_array_m2 integer,
  max_panels integer,
  panel_w integer,
  max_kwp integer,
  max_kwh_dc_year bigint,
  kwh_ac_year_est bigint,
  sunshine_hours integer,
  roof_segments integer,
  building_offset_m integer,
  note text,
  checked_on date,
  source text
);

create table if not exists public.google_place_checks (
  lead_id bigint,
  match text,
  place_id text,
  similarity numeric,
  pincode_in_address boolean,
  km_from_pincode numeric,
  business_status text,
  primary_type text,
  name text,
  address text,
  lat numeric,
  lng numeric,
  checked_on date,
  refresh_by date,
  candidates jsonb
);

create table if not exists public.subscriptions (
  id uuid,
  org_id uuid,
  pincode text,
  seat text,
  price_monthly integer,
  status text,
  starts_on date,
  ends_on date,
  created_at timestamptz
);

create table if not exists public.pipeline_runs (
  id bigint,
  pincode text,
  stage text,
  ran_at timestamptz,
  detail text
);

create table if not exists public.api_usage (
  month text,
  sku text,
  calls integer,
  free_cap integer
);

create table if not exists public.imagery_records (
  id bigint,
  roof_id integer,
  source text,
  imagery_date text,
  date_precision text,
  view_url text,
  checked_on date,
  note text
);

create table if not exists public.lead_roofs (
  lead_id bigint,
  roof_id integer,
  how_matched text,
  distance_m integer,
  shared_by integer,
  planning_kwp numeric
);

create table if not exists public.roofs (
  roof_id integer,
  corporation text,
  pincode text,
  nearest_post_office text,
  lat numeric,
  lng numeric,
  geom geometry(Point,4326),
  area_m2 integer,
  area_sqft integer,
  est_kwp integer,
  confidence numeric,
  plus_code text,
  industrial_estate text,
  source text
);

create table if not exists public.msme_leads (
  lead_id bigint,
  enterprise_name text,
  pincode text,
  corporation text,
  district text,
  udyam_registered_on date,
  nic_code text,
  activity text,
  address text,
  mfg_activity_count integer,
  base_score integer,
  base_grade text,
  is_company_name boolean,
  mca_cin text,
  mca_pin_match text,
  addr_has_number boolean,
  addr_has_locality boolean,
  addr_estate_word text,
  dup_registrations integer,
  registry_points integer,
  estate_osm_id text,
  estate_match_how text,
  google_points numeric,
  roof_points numeric,
  verified_score numeric,
  verified_grade text,
  verify_level text,
  flags text,
  source text,
  dedupe_key text,
  prelim_score numeric,
  last_seen_on date
);
