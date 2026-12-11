-- 14: Rooftop imagery and intelligence store.  STATUS: DRAFT, NOT APPLIED. Preview (sdqviulivyswrasldkgs) only, after approval.
--
-- Additive only: creates new tables, views, two functions and one private storage bucket.
-- It does not alter, rewrite or delete any existing table or row (roofs, lead_roofs, solar_insights,
-- visual_reviews, imagery_records, api_usage and api_caps stay exactly as they are and keep their roles).
--
-- Reuse, not duplication:
--   roofs            = the building (Open Buildings centroid, area, confidence)     -> unchanged, still the roof key
--   lead_roofs       = the PRIMARY building matched to each lead                    -> unchanged
--   solar_insights   = Google Solar buildingInsights (30-day cache, see 21.2 terms)  -> unchanged; retention view below
--   visual_reviews   = SolarCircle's own review                                     -> unchanged
--   imagery_records  = date-only imagery notes (no files)                           -> unchanged, read through roof_imagery_timeline
--   api_usage/api_caps + sc_charge()  = monthly usage and free-tier caps           -> reused for any metered provider
--
-- New:
--   roof_sources        provider/dataset/licence/attribution/retention for every new record (rooftop_source_records)
--   roof_footprints     footprint polygons (Open Buildings v3 polygons; CC BY 4.0 / ODbL)  (rooftop_geometry)
--   roof_images         stored image files + metadata, many per roof, history kept      (rooftop_imagery + _captures)
--   roof_detections     detections with model provenance (new detections only)          (rooftop_detections)
--   lead_roof_links     ADDITIONAL roofs per lead (the primary stays in lead_roofs)
--   roof_ingest_tasks   idempotent, resumable, retryable work queue
--   storage bucket roof-imagery (private)
--
-- Access: RLS on, no policies, nothing granted to anon/authenticated. Only the service role (server code) reads or writes.
-- Public pages never read these tables directly; images reach a browser only through short-lived signed URLs made server-side.

begin;

-- ---------- 1. sources, licences, retention ----------
create table if not exists public.roof_sources (
  id              smallint generated always as identity primary key,
  code            text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),   -- e.g. open_buildings_v3
  provider        text not null,                    -- Google Research, Google Maps Platform, SolarCircle, ...
  dataset         text not null,                    -- Open Buildings v3 polygons, Solar API buildingInsights, ...
  version         text,
  licence         text not null,                    -- 'CC BY 4.0 or ODbL 1.0', 'Google Maps Platform ToS', ...
  licence_url     text,
  attribution     text not null,                    -- text that must accompany any display
  retention       text not null check (retention in ('permanent', 'cache_30d', 'reference_only')),
  may_store_files boolean not null default false,   -- may image FILES from this source go into storage at all
  public_display  boolean not null default false,   -- may it be shown on public trial pages
  terms_checked_on date not null,
  note            text
);

-- What we know today (terms read 2026-12-08). Google Maps imagery is reference_only: ToS 3.2.3(a)/(b) forbid
-- storing it; Solar API data may be cached 30 days (Service Specific Terms 21.2).
insert into public.roof_sources (code, provider, dataset, version, licence, licence_url, attribution, retention, may_store_files, public_display, terms_checked_on, note) values
  ('open_buildings_v3', 'Google Research', 'Open Buildings footprints', 'v3 (inference May 2023)', 'CC BY 4.0 or ODbL 1.0 (user''s choice)',
   'https://sites.research.google/gr/open-buildings/', 'Building footprints: Google Open Buildings v3, CC BY 4.0', 'permanent', false, true, '2026-12-08',
   'Polygons + confidence + plus code only; no imagery files are distributed.'),
  ('google_solar_api', 'Google Maps Platform', 'Solar API buildingInsights', 'v1', 'Google Maps Platform ToS + Service Specific Terms s.21',
   'https://cloud.google.com/maps-platform/terms/maps-service-terms', 'Solar data © Google', 'cache_30d', false, true, '2026-12-08',
   'Delete or refresh within 30 days unless incorporated into a fixed-media proposal for a Downstream Transaction (21.2). Permitted use limited by 21.1.'),
  ('google_maps_embed', 'Google Maps Platform', 'Maps Embed API satellite view', null, 'Google Maps Platform ToS',
   'https://cloud.google.com/maps-platform/terms', 'Imagery © Google', 'reference_only', false, true, '2026-12-08',
   'Live iframe only; nothing is stored.'),
  ('google_maps_static', 'Google Maps Platform', 'Maps Static API satellite image', null, 'Google Maps Platform ToS',
   'https://cloud.google.com/maps-platform/terms', 'Imagery © Google', 'reference_only', false, false, '2026-12-08',
   'Paid beyond the free tier. May be displayed live; may not be stored, pre-fetched or rehosted (3.2.3).'),
  ('bing_aerial_link', 'Microsoft', 'Bing Maps aerial (link only)', null, 'Microsoft Bing Maps terms',
   'https://www.microsoft.com/maps/product/terms', 'Imagery © Microsoft', 'reference_only', false, false, '2026-12-08',
   'Existing 65 review links only. Free/basic Bing Maps accounts retired 30 Jun 2025; no API use planned.'),
  ('solarcircle_site_photo', 'SolarCircle', 'Site or drone photos taken with the owner''s permission', null, 'Owned by SolarCircle / contributor',
   null, 'Photo: SolarCircle', 'permanent', true, false, '2026-12-08',
   'The only image source currently cleared for storage. Public display needs the owner''s consent per image.')
on conflict (code) do nothing;

-- ---------- 2. footprint polygons ----------
create table if not exists public.roof_footprints (
  roof_id        integer primary key references public.roofs(roof_id),
  footprint      geometry(MultiPolygon, 4326) not null,
  area_m2        numeric not null check (area_m2 > 0),          -- as published by the source (measured by its model)
  confidence     numeric check (confidence > 0 and confidence <= 1),
  plus_code      text,
  source_id      smallint not null references public.roof_sources(id),
  source_version text not null,                                  -- never replaced by an older version
  acquired_on    date not null default current_date,
  constraint roof_footprints_valid check (ST_IsValid(footprint))
);
create index if not exists roof_footprints_geom on public.roof_footprints using gist (footprint);

-- ---------- 3. image files + metadata (each row is one capture; history is kept) ----------
create table if not exists public.roof_images (
  id               uuid primary key default gen_random_uuid(),
  roof_id          integer not null references public.roofs(roof_id),
  source_id        smallint not null references public.roof_sources(id),
  source_ref       text,                                   -- provider's own id for the image/scene, if any
  storage_bucket   text not null default 'roof-imagery' check (storage_bucket = 'roof-imagery'),
  storage_path     text not null unique check (storage_path ~ '^[0-9a-f]{2}/[0-9a-f]{64}\.(jpg|png|webp|tif)$'),
  content_type     text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/tiff')),
  bytes            integer not null check (bytes > 0 and bytes <= 20971520),
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  width_px         integer check (width_px > 0),
  height_px        integer check (height_px > 0),
  gsd_m            numeric check (gsd_m > 0),              -- ground sample distance (metres per pixel), if known
  center           geometry(Point, 4326),
  bounds           geometry(Polygon, 4326),
  captured_on      date,                                   -- when the picture was taken (null = unknown)
  capture_precision text not null default 'unknown' check (capture_precision in ('day', 'month', 'year', 'unknown')),
  acquired_on      date not null default current_date,     -- when we obtained it
  uploaded_at      timestamptz not null default now(),
  quality          text check (quality in ('high', 'medium', 'low')),
  status           text not null default 'stored' check (status in ('stored', 'quarantined', 'expired', 'withdrawn')),
  licence_note     text,                                   -- per-image terms, e.g. owner consent reference
  public_ok        boolean not null default false,         -- owner consented to public display
  retain_until     date,                                   -- null = permanent (only for permanent sources)
  created_by       text not null default 'ingest',
  unique (roof_id, sha256)
);
create index if not exists roof_images_roof on public.roof_images (roof_id, captured_on desc nulls last);
create index if not exists roof_images_sha on public.roof_images (sha256);

-- A file may only be stored for a source that allows it.
create or replace function public.sc_roof_image_source_check() returns trigger language plpgsql set search_path = '' as $$
declare ok boolean; ret text;
begin
  select may_store_files, retention into ok, ret from public.roof_sources where id = new.source_id;
  if not coalesce(ok, false) then raise exception 'source % may not store image files', new.source_id; end if;
  if ret = 'cache_30d' and (new.retain_until is null or new.retain_until > new.acquired_on + 30) then
    raise exception 'cached imagery must expire within 30 days';
  end if;
  return new;
end $$;
drop trigger if exists roof_images_source_check on public.roof_images;
create trigger roof_images_source_check before insert or update of source_id, retain_until on public.roof_images
  for each row execute function public.sc_roof_image_source_check();

-- ---------- 4. detections (new ones; Open Buildings confidence stays in roofs.confidence) ----------
create table if not exists public.roof_detections (
  id             bigint generated always as identity primary key,
  roof_id        integer not null references public.roofs(roof_id),
  kind           text not null check (kind in ('building', 'existing_solar', 'roof_material', 'obstruction', 'usable_area')),
  result         jsonb not null,                    -- e.g. {"present": true} or {"usable_m2": 410}
  confidence     numeric check (confidence >= 0 and confidence <= 1),
  method         text not null check (method in ('model', 'human_review', 'provider')),
  model          text,                              -- name@version when method = model
  image_id       uuid references public.roof_images(id),
  source_id      smallint references public.roof_sources(id),
  detected_at    timestamptz not null default now(),
  unique (roof_id, kind, method, model, image_id)
);

-- ---------- 5. additional roofs per lead ----------
create table if not exists public.lead_roof_links (
  lead_id      bigint not null references public.msme_leads(lead_id) on delete cascade,
  roof_id      integer not null references public.roofs(roof_id),
  role         text not null check (role in ('additional_building', 'candidate')),
  how_matched  text not null,
  distance_m   integer check (distance_m >= 0),
  added_on     date not null default current_date,
  primary key (lead_id, roof_id)
);
create index if not exists lead_roof_links_roof on public.lead_roof_links (roof_id);

-- ---------- 6. ingestion queue ----------
create table if not exists public.roof_ingest_tasks (
  id              bigint generated always as identity primary key,
  roof_id         integer not null references public.roofs(roof_id),
  source_id       smallint not null references public.roof_sources(id),
  kind            text not null check (kind in ('footprint', 'image', 'solar', 'detection')),
  status          text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'skipped')),
  attempts        smallint not null default 0,
  max_attempts    smallint not null default 5,
  next_attempt_at timestamptz not null default now(),
  locked_until    timestamptz,
  last_error      text check (length(last_error) <= 500),
  result_ref      text,                            -- e.g. roof_images.id or 'unchanged'
  cost_units      integer not null default 0,      -- metered calls spent on this task
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (roof_id, source_id, kind)
);
create index if not exists roof_ingest_tasks_ready on public.roof_ingest_tasks (status, next_attempt_at) where status in ('queued', 'failed');

-- Claim up to p_limit ready tasks atomically (skip locked), so concurrent or resumed workers never double-process.
create or replace function public.sc_claim_roof_tasks(p_kind text, p_limit integer, p_lease_seconds integer default 300)
returns setof public.roof_ingest_tasks language sql set search_path = '' as $$
  update public.roof_ingest_tasks t set status = 'running', attempts = t.attempts + 1,
         locked_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
  where t.id in (
    select id from public.roof_ingest_tasks
    where kind = p_kind and next_attempt_at <= now() and attempts < max_attempts
      and (status in ('queued', 'failed') or (status = 'running' and locked_until < now()))   -- expired lease = interrupted run
    order by next_attempt_at, id
    limit least(greatest(p_limit, 1), 500)
    for update skip locked)
  returning t.*
$$;

-- ---------- 7. read models ----------
-- Every roof a lead is associated with: the primary match plus any additional links.
create or replace view public.lead_roof_all with (security_invoker = true) as
  select lead_id, roof_id, 'primary'::text as role, how_matched, distance_m, shared_by from public.lead_roofs where roof_id is not null
  union all
  select l.lead_id, l.roof_id, l.role, l.how_matched, l.distance_m,
         (select count(*)::smallint from public.lead_roofs x where x.roof_id = l.roof_id) from public.lead_roof_links l;

-- The best stored image per roof: newest capture first, then quality, then resolution. Older images never displace newer ones.
create or replace view public.roof_image_current with (security_invoker = true) as
  select distinct on (roof_id) *
  from public.roof_images where status = 'stored' and (retain_until is null or retain_until >= current_date)
  order by roof_id, captured_on desc nulls last,
           case quality when 'high' then 0 when 'medium' then 1 when 'low' then 2 else 3 end, gsd_m asc nulls last, uploaded_at desc;

-- One timeline of everything known about a roof's imagery: legacy date notes + stored files.
create or replace view public.roof_imagery_timeline with (security_invoker = true) as
  select roof_id, source as source_label, imagery_date as capture_label, date_precision, null::uuid as image_id, view_url, checked_on as recorded_on
  from public.imagery_records
  union all
  select i.roof_id, s.dataset, coalesce(to_char(i.captured_on, 'YYYY-MM-DD'), 'unknown'), i.capture_precision, i.id, null, i.acquired_on
  from public.roof_images i join public.roof_sources s on s.id = i.source_id;

-- Google Solar rows and when the 30-day cache allowance ends (Service Specific Terms 21.2).
create or replace view public.roof_solar_retention with (security_invoker = true) as
  select roof_id, checked_on, checked_on + 30 as delete_or_refresh_by, (checked_on + 30) <= current_date as overdue
  from public.solar_insights;

-- ---------- 8. lock down ----------
do $$ declare t text; begin
  foreach t in array array['roof_sources','roof_footprints','roof_images','roof_detections','lead_roof_links','roof_ingest_tasks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['lead_roof_all','roof_image_current','roof_imagery_timeline','roof_solar_retention'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on function public.sc_claim_roof_tasks(text, integer, integer) from public, anon, authenticated;
revoke all on function public.sc_roof_image_source_check() from public, anon, authenticated;

-- ---------- 9. private storage bucket (no storage.objects policies: service role only) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('roof-imagery', 'roof-imagery', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'image/tiff'])
on conflict (id) do nothing;

commit;
