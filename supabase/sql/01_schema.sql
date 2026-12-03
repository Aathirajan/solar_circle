-- SolarCircle lead database: Tamil Nadu 25 corporations
-- Every table has row level security on with no policies: only the service role (server side) can read or write.
create extension if not exists postgis;

create table if not exists pincodes (
  pincode            text primary key,
  corporation        text not null,
  post_offices       text,
  lat                double precision,
  lng                double precision,
  how_assigned       text,
  tier               text,
  price_exclusive    integer,          -- ₹/month
  price_shared       integer,          -- ₹/month per shared seat
  est_mwp_roofs      numeric,          -- roofs ≥10k sq ft, Open Buildings estimate
  project_value_cr   numeric,
  pricing_note       text,
  updated_at         timestamptz default now()
);

create table if not exists mca_companies (
  cin                text primary key,
  name               text not null,
  status             text,
  company_class      text,
  paidup_lakh        numeric,
  incorporated_on    date,
  registered_address text,
  registered_pincode text,
  industrial_class   text,
  source             text default 'MCA Company Master Data via data.gov.in',
  pulled_on          date
);

create table if not exists industrial_estates (
  osm_id             text primary key,     -- way/123 or relation/456
  name               text,
  geom               geometry(MultiPolygon,4326),
  centroid           geometry(Point,4326),
  source             text default '© OpenStreetMap contributors (ODbL)'
);
create index if not exists industrial_estates_geom on industrial_estates using gist(geom);

create table if not exists roofs (
  roof_id            integer primary key,  -- stable id from the Open Buildings extract
  corporation        text,
  pincode            text,
  nearest_post_office text,
  lat                double precision not null,
  lng                double precision not null,
  geom               geometry(Point,4326),
  area_m2            integer,
  area_sqft          integer,
  est_kwp            integer,             -- sq ft × 0.65 / 100
  confidence         numeric,
  plus_code          text,
  industrial_estate  text,                -- OSM industrial zone the roof sits in, if any
  source             text default 'Google Open Buildings v3 (CC BY 4.0), inference May 2023'
);
create index if not exists roofs_geom on roofs using gist(geom);
create index if not exists roofs_pincode on roofs(pincode);

create table if not exists msme_leads (
  lead_id            bigint primary key,
  enterprise_name    text,               -- blank on some Udyam records
  pincode            text references pincodes(pincode),
  corporation        text,
  district           text,
  udyam_registered_on date,
  nic_code           text,
  activity           text,
  address            text,
  mfg_activity_count smallint,
  base_score         smallint,
  base_grade         text,
  is_company_name    boolean,
  mca_cin            text references mca_companies(cin),
  mca_pin_match      text,
  addr_has_number    boolean,
  addr_has_locality  boolean,
  addr_estate_word   text,
  dup_registrations  smallint,
  registry_points    smallint,
  estate_osm_id      text references industrial_estates(osm_id),
  estate_match_how   text,
  google_points      numeric,
  roof_points        numeric,
  verified_score     numeric,
  verified_grade     text,               -- VA, VB, VC, VD, X (closed on MCA), XG (closed on Google)
  verify_level       text,
  flags              text,
  source             text default 'Udyam via data.gov.in'
);
create index if not exists msme_leads_pin_grade on msme_leads(pincode, verified_grade);
create index if not exists msme_leads_grade on msme_leads(verified_grade);

-- Google Maps Platform content: name, address and location may be kept 30 days only; place_id may be kept.
create table if not exists google_place_checks (
  lead_id            bigint primary key references msme_leads(lead_id) on delete cascade,
  match              text,               -- found / found, other site / possible / not found (+ closed on Google)
  place_id           text,
  similarity         numeric,
  pincode_in_address boolean,
  km_from_pincode    numeric,
  business_status    text,
  primary_type       text,
  name               text,
  address            text,
  lat                double precision,
  lng                double precision,
  checked_on         date not null,
  refresh_by         date not null
);
create index if not exists google_place_checks_refresh on google_place_checks(refresh_by);

create table if not exists lead_roofs (
  lead_id            bigint primary key references msme_leads(lead_id) on delete cascade,
  roof_id            integer references roofs(roof_id),
  how_matched        text,
  distance_m         integer,
  shared_by          smallint,           -- distinct Google businesses on the same roof
  planning_kwp       numeric             -- lower of our estimate and Google Solar max layout
);
create index if not exists lead_roofs_roof on lead_roofs(roof_id);

create table if not exists solar_insights (
  roof_id            integer primary key references roofs(roof_id),
  imagery_date       text,               -- YYYY-MM from Google Solar API
  imagery_quality    text,
  roof_area_m2       integer,
  max_array_m2       integer,
  max_panels         integer,
  panel_w            integer,
  max_kwp            integer,
  max_kwh_dc_year    bigint,
  kwh_ac_year_est    bigint,             -- DC × 0.85
  sunshine_hours     integer,
  roof_segments      smallint,
  building_offset_m  integer,
  note               text,
  checked_on         date,
  source             text default 'Google Solar API buildingInsights'
);

create table if not exists visual_reviews (
  roof_id            integer primary key references roofs(roof_id),
  grade              text,               -- Prime / Good / Already solar / Not a target / Recheck
  existing_solar     text,
  building_seen      text,
  note               text,
  imagery_source     text,
  reviewed_on        date,
  reviewer           text
);

-- What imagery stands behind each roof, how old it is, and a link to look at it.
create table if not exists imagery_records (
  id                 bigserial primary key,
  roof_id            integer references roofs(roof_id),
  source             text,               -- Open Buildings footprint / Google Solar API / Bing aerial review
  imagery_date       text,               -- YYYY-MM, YYYY, or 'unknown'
  date_precision     text,               -- exact month / dataset year / unknown
  view_url           text,
  checked_on         date,
  note               text
);
create index if not exists imagery_records_roof on imagery_records(roof_id);

create table if not exists pipeline_jobs (
  id                 integer primary key,
  pincodes           text,
  stage              smallint,
  created_at         timestamptz,
  finished_at        timestamptz
);
create table if not exists pipeline_runs (
  id                 bigserial primary key,
  pincode            text,
  stage              text,
  ran_at             timestamptz,
  detail             text
);
create table if not exists api_usage (
  month              text,
  sku                text,
  calls              integer,
  free_cap           integer,
  primary key (month, sku)
);

-- One row per sellable lead, everything an EPC sees.
create or replace view lead_cards with (security_invoker = true) as
select l.lead_id, l.enterprise_name, l.pincode, l.corporation, p.tier, l.verified_grade, l.verified_score,
       l.activity, l.address, m.status as mca_status, m.paidup_lakh,
       e.name as industrial_estate, g.match as google_match, g.business_status, g.refresh_by as google_refresh_by,
       r.area_sqft as roof_sqft, lr.planning_kwp, s.kwh_ac_year_est, s.imagery_date as solar_imagery,
       v.grade as satellite_grade, v.existing_solar, l.flags
from msme_leads l
join pincodes p using (pincode)
left join mca_companies m on m.cin = l.mca_cin
left join industrial_estates e on e.osm_id = l.estate_osm_id
left join google_place_checks g using (lead_id)
left join lead_roofs lr using (lead_id)
left join roofs r on r.roof_id = lr.roof_id
left join solar_insights s on s.roof_id = lr.roof_id
left join visual_reviews v on v.roof_id = lr.roof_id
where l.verified_grade in ('VA','VB');

-- Google content past its 30-day limit: refresh or clear these.
create or replace view google_checks_due with (security_invoker = true) as
select lead_id, place_id, checked_on, refresh_by from google_place_checks where refresh_by <= current_date;

do $$ declare t text; begin
  foreach t in array array['pincodes','mca_companies','industrial_estates','roofs','msme_leads','google_place_checks','lead_roofs',
                           'solar_insights','visual_reviews','imagery_records','pipeline_jobs','pipeline_runs','api_usage'] loop
    execute format('alter table %I enable row level security', t);
  end loop; end $$;
