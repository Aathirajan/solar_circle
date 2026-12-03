-- SolarCircle pipeline inside Postgres. Ported from the laptop scripts (grade_all, v1, v2, v3, v5_roofs, merge).
-- Stages per pincode: udyam (edge) > grade > registry > estate > prelim > places (edge) > roofs > solar (edge) > finalize > stats

-- ---------- helpers ----------
create or replace function public.sc_norm_name(n text) returns text language sql immutable parallel safe set search_path = '' as $$
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           replace(upper(coalesce(n, '')), '&', ' AND '), '^M\s*/\s*S\.?\s*', ''),
           '[^A-Z0-9 ]', ' ', 'g'),
           '\m(PRIVATE|PVT|LIMITED|LTD|OPC|P|PRIVATELIMITED|PVTLTD|THE)\M', ' ', 'g'),
           '\s+', ' ', 'g')), '')
$$;
create or replace function public.sc_dedupe_key(n text, pin text) returns text language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(upper(coalesce(n, '')), '[^A-Z0-9]', '', 'g') || '|' || pin
$$;
-- distinctive words of an address or estate name (v2 toks)
create or replace function public.sc_tokens(s text) returns text[] language sql immutable parallel safe set search_path = '' as $$
  select coalesce(array_agg(distinct t), '{}') from regexp_split_to_table(regexp_replace(upper(coalesce(s, '')), '[^A-Z]+', ' ', 'g'), ' ') t
  where length(t) >= 4 and t not in (
    'INDUSTRIAL','ESTATE','AREA','PARK','COMPLEX','SIDCO','SIPCOT','TANSIDCO','LIMITED','PRIVATE','INDIA','ROAD','PHASE','UNIT','GROWTH','CENTRE','CENTER','ZONE',
    'CHENNAI','MADRAS','COIMBATORE','TIRUPPUR','TIRUPUR','ERODE','SALEM','KARUR','MADURAI','TRICHY','TIRUCHIRAPALLI','TIRUCHIRAPPALLI','TIRUNELVELI','THOOTHUKUDI',
    'TUTICORIN','VELLORE','HOSUR','KRISHNAGIRI','CUDDALORE','THANJAVUR','DINDIGUL','NAGERCOIL','KANYAKUMARI','SIVAKASI','VIRUDHUNAGAR','NAMAKKAL','KANCHIPURAM',
    'KANCHEEPURAM','TIRUVALLUR','THIRUVALLUR','AVADI','TAMBARAM','PUDUKKOTTAI','KARAIKUDI','SIVAGANGAI','TIRUVANNAMALAI','TAMIL','NADU','TAMILNADU','DISTRICT',
    'TALUK','POST','NEAR','OPPOSITE','BEHIND','STREET','NAGAR','MAIN','CROSS')
$$;

-- ---------- columns and tables the pipeline needs ----------
alter table public.msme_leads add column if not exists dedupe_key text;
alter table public.msme_leads add column if not exists prelim_score numeric;
alter table public.msme_leads add column if not exists last_seen_on date;
update public.msme_leads set dedupe_key = public.sc_dedupe_key(enterprise_name, pincode) where dedupe_key is null;
create unique index if not exists msme_leads_dedupe on public.msme_leads(dedupe_key);
create sequence if not exists public.msme_leads_lead_id_seq owned by public.msme_leads.lead_id;
select setval('public.msme_leads_lead_id_seq', (select coalesce(max(lead_id), 0) + 1 from public.msme_leads), false);
alter table public.msme_leads alter column lead_id set default nextval('public.msme_leads_lead_id_seq');

alter table public.mca_companies add column if not exists name_key text generated always as (public.sc_norm_name(name)) stored;
create index if not exists mca_companies_name_key on public.mca_companies(name_key);

alter table public.google_place_checks add column if not exists candidates jsonb;   -- Google content: 30-day limit like the rest of the row

create table if not exists public.udyam_raw (
  pincode text not null, enterprise_name text, registration_date text, district text, address text, activities jsonb,
  fetched_at timestamptz default now());
create index if not exists udyam_raw_pin on public.udyam_raw(pincode);

create table if not exists public.nic_power (nic2 smallint primary key, points smallint not null);
insert into public.nic_power values (17,3),(18,3),(22,3),(23,3),(24,3),(13,3),(25,2),(14,2),(10,2),(11,2),(20,2),(21,2),(15,2),(16,2),(27,2),(28,2),(29,2),(30,2),
  (26,1),(31,1),(32,1),(33,1),(12,1),(19,1) on conflict do nothing;

create table if not exists public.api_caps (sku text primary key, free_cap integer not null);
insert into public.api_caps values ('places_text_search_pro', 5000), ('solar_building_insights', 10000) on conflict do nothing;

create table if not exists public.pipeline_queue (
  id bigserial primary key, pincode text not null references public.pincodes(pincode), requested_by text,
  status text not null default 'queued' check (status in ('queued','running','done','failed','paused','cancelled')),
  stage text not null default 'udyam', progress jsonb not null default '{}', log text not null default '',
  error text, locked_until timestamptz, created_at timestamptz default now(), started_at timestamptz, updated_at timestamptz, finished_at timestamptz);
create index if not exists pipeline_queue_status on public.pipeline_queue(status, created_at);
create unique index if not exists pipeline_queue_one_open_per_pin on public.pipeline_queue(pincode) where status in ('queued','running','paused');

create table if not exists public.pipeline_settings (key text primary key, value text not null);
insert into public.pipeline_settings values ('worker_token', encode(extensions.gen_random_bytes(24), 'hex')) on conflict do nothing;

alter table public.udyam_raw enable row level security;
alter table public.nic_power enable row level security;
alter table public.api_caps enable row level security;
alter table public.pipeline_queue enable row level security;
alter table public.pipeline_settings enable row level security;

-- ---------- free-tier guard: charge n calls, or refuse ----------
create or replace function public.sc_charge(p_sku text, p_n integer) returns boolean language plpgsql set search_path = '' as $$
declare m text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'); cap integer; ok boolean;
begin
  select free_cap into cap from public.api_caps where sku = p_sku;
  if cap is null then raise exception 'unknown sku %', p_sku; end if;
  insert into public.api_usage(month, sku, calls, free_cap) values (m, p_sku, 0, cap) on conflict (month, sku) do update set free_cap = excluded.free_cap;
  update public.api_usage set calls = calls + p_n where month = m and sku = p_sku and calls + p_n <= cap returning true into ok;
  return coalesce(ok, false);
end $$;

-- ---------- grade: Udyam staging -> msme_leads (grade_all) ----------
create or replace function public.sc_stage_grade(p_pin text) returns jsonb language plpgsql set search_path = '' set statement_timeout = '60s' as $$
declare n_new int; n_upd int; corp text;
begin
  select corporation into corp from public.pincodes where pincode = p_pin;
  if corp is null then raise exception 'pincode % is not in the database', p_pin; end if;
  create temp table g on commit drop as
  with r as (
    select u.*, upper(coalesce(u.enterprise_name, '')) un, upper(coalesce(u.address, '')) ua,
           (select array_agg(a->>'NIC5DigitId' order by o) from jsonb_array_elements(coalesce(u.activities, '[]')) with ordinality x(a, o)
             where (a->>'NIC5DigitId') ~ '^\d{2}' and left(a->>'NIC5DigitId', 2)::int between 10 and 33) mfg
    from public.udyam_raw u where u.pincode = p_pin),
  s as (
    select r.*, (select max(coalesce(np.points, 1)) from unnest(r.mfg) c left join public.nic_power np on np.nic2 = left(c, 2)::smallint)
      + case when un ~ '(PVT|PRIVATE|LIMITED|\mLTD|LLP)' then 3 else 0 end
      + case when un ~ '(INDUSTR|MILL|OFFSET|PRINT|PAPER|BOARD|PACK|PLAST|MATCH|FIREWORK|FACTORY|CARTON|LITHO|POLY|TEX|SPINN|WEAV|DYE|FOUNDR|ENGINEER|METAL|STEEL|CHEMICAL|PROCESS|MANUFACTUR|KNIT|GARMENT|FABRIC|CASTING|FORG|PUMP|MOTOR)' then 2 else 0 end
      + case when ua ~ '(SIDCO|ESTATE|INDUSTRIAL|S\.?\s?F\.?\s?NO|SURVEY|S\.\s?NO|SIPCOT)' then 2 else 0 end
      + case when cardinality(r.mfg) > 1 then 1 else 0 end
      + case when r.registration_date ~ '^\d{2}/\d{2}/\d{4}$' and right(r.registration_date, 4)::int <= 2021 then 1 else 0 end as score
    from r where r.mfg is not null and cardinality(r.mfg) > 0)
  select distinct on (public.sc_dedupe_key(enterprise_name, p_pin)) public.sc_dedupe_key(enterprise_name, p_pin) k, enterprise_name, district,
    case when registration_date ~ '^\d{2}/\d{2}/\d{4}$' then to_date(registration_date, 'DD/MM/YYYY') end reg, mfg[1] nic,
    (select a->>'Description' from jsonb_array_elements(activities) a where a->>'NIC5DigitId' = mfg[1] limit 1) descr,
    regexp_replace(coalesce(address, ''), '\s+', ' ', 'g') addr, cardinality(mfg) n_mfg, score,
    case when score >= 8 then 'A' when score >= 6 then 'B' when score >= 4 then 'C' else 'D' end grade
  from s order by public.sc_dedupe_key(enterprise_name, p_pin), score desc, registration_date, address;

  update public.msme_leads l set enterprise_name = g.enterprise_name, udyam_registered_on = g.reg, nic_code = g.nic, activity = g.descr, address = g.addr,
         mfg_activity_count = g.n_mfg, base_score = g.score, base_grade = g.grade, district = coalesce(g.district, l.district), last_seen_on = current_date
    from g where l.dedupe_key = g.k;
  get diagnostics n_upd = row_count;
  insert into public.msme_leads(enterprise_name, pincode, corporation, district, udyam_registered_on, nic_code, activity, address, mfg_activity_count,
         base_score, base_grade, dedupe_key, last_seen_on, verified_grade)
    select g.enterprise_name, p_pin, corp, g.district, g.reg, g.nic, g.descr, g.addr, g.n_mfg, g.score, g.grade, g.k, current_date, 'VD'
    from g where not exists (select 1 from public.msme_leads l where l.dedupe_key = g.k);
  get diagnostics n_new = row_count;
  return jsonb_build_object('raw', (select count(*) from public.udyam_raw where pincode = p_pin), 'manufacturers', (select count(*) from g), 'new', n_new, 'updated', n_upd);
end $$;

-- ---------- registry: company register + address checks (v1) ----------
create or replace function public.sc_stage_registry(p_pin text) returns jsonb language plpgsql set search_path = '' set statement_timeout = '60s' as $$
begin
  with base as (
    select l.lead_id, l.pincode, l.enterprise_name, coalesce(l.address, '') a,
           coalesce(l.enterprise_name, '') ~* '\m(PVT|PRIVATE|LTD|LIMITED|LLP|OPC)\M' is_co,
           public.sc_norm_name(l.enterprise_name) nk,
           count(*) over (partition by public.sc_norm_name(l.enterprise_name)) dups
    from public.msme_leads l where l.pincode = p_pin),
  m as (
    select b.*, h.cin, h.status, h.paidup_lakh, h.registered_pincode
    from base b left join lateral (
      select c.cin, c.status, c.paidup_lakh, c.registered_pincode from public.mca_companies c
      where b.is_co and b.nk is not null and c.name_key = b.nk
      order by (coalesce(c.registered_pincode, '') <> b.pincode), (left(coalesce(c.registered_pincode, ''), 3) <> left(b.pincode, 3)), (c.status <> 'Active')
      limit 1) h on true),
  f as (
    select m.*, (a ~* '\y(PLOT|S\.?\s?F\.?\s?NO|SURVEY|SF NO|S NO|SHED|DOOR|NO\.?\s*\d|\d+\s*/\s*\d+|\d+[A-Z]?\y)') has_no,
           (a ~* '\m(ROAD|RD|STREET|ST|NAGAR|SALAI|MAIN|COLONY|LAYOUT|AVENUE|PALAYAM|PATTI|PURAM|PET|KUPPAM|VILLAGE|PUDUR|HIGHWAY|BYE ?PASS)\M') has_loc,
           upper(substring(a from '(?i)(SIDCO|SIPCOT|TANSIDCO|INDUSTRIAL ESTATE|IND\.? ESTATE|INDL\.? ESTATE|INDUSTRIAL PARK|SEZ|EXPORT PROCESSING|INDUSTRIAL AREA|INDUSTRIAL COMPLEX)')) est,
           case when m.cin is null then null when m.registered_pincode = m.pincode then 'same'
                when left(m.registered_pincode, 4) = left(m.pincode, 4) then 'near' else 'other' end pinm
    from m)
  update public.msme_leads l set
    is_company_name = f.is_co, mca_cin = f.cin, mca_pin_match = f.pinm, addr_has_number = f.has_no, addr_has_locality = f.has_loc,
    addr_estate_word = f.est, dup_registrations = f.dups,
    registry_points = (case when f.has_no then 1 else 0 end) + (case when f.has_loc then 1 else 0 end) + (case when f.est is not null then 1 else 0 end)
      + (case when f.status = 'Active' then 2 when f.status is not null then -4 else 0 end) + (case when f.pinm in ('same','near') then 1 else 0 end)
      + (case when coalesce(f.paidup_lakh, 0) >= 100 then 2 when coalesce(f.paidup_lakh, 0) >= 25 then 1 else 0 end),
    flags = nullif(concat_ws('; ', case when not f.has_no then 'no door/plot no' end, case when not f.has_loc then 'no street/locality' end,
      case when f.status is not null and f.status <> 'Active' then 'MCA: ' || f.status end,
      case when f.dups > 1 then f.dups || ' Udyam regs same name+pin' end), ''),
    verify_level = case when f.status is not null and f.status <> 'Active' then 'X Dead/closed company'
                        when f.status = 'Active' and f.has_no then 'L2 Company confirmed'
                        when f.has_no and f.has_loc then 'L1 Address checked' else 'L0 Weak address' end,
    estate_osm_id = null, estate_match_how = null
  from f where l.lead_id = f.lead_id;
  return jsonb_build_object('leads', (select count(*) from public.msme_leads where pincode = p_pin),
    'mca_active', (select count(*) from public.msme_leads l join public.mca_companies c on c.cin = l.mca_cin where l.pincode = p_pin and c.status = 'Active'));
end $$;

-- ---------- estate: address names an estate mapped in OSM near the pincode (v2) ----------
create or replace function public.sc_stage_estate(p_pin text) returns jsonb language plpgsql set search_path = '' set statement_timeout = '60s' as $$
declare n int;
begin
  update public.msme_leads set estate_match_how = 'address is a postal/residential name near an estate, not counted'
   where pincode = p_pin and upper(coalesce(address, '')) ~ '((SIPCOT|SIDCO)\s*(POST|NAGAR|STAFF|COLONY|QUARTERS|HOUSING)|STAFF COLONY)';
  with c as (select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography g from public.pincodes where pincode = p_pin and lat is not null),
  cand as (
    select l.lead_id, e.osm_id, e.name,
           extensions.st_distance(c.g, e.centroid::extensions.geography) / 1000 km,
           cardinality(array(select unnest(public.sc_tokens(l.address)) intersect select unnest(public.sc_tokens(e.name)))) ov,
           (upper(e.name) ~ '(SIDCO|SIPCOT|INDUSTRIAL ESTATE|INDUSTRIAL PARK|INDUSTRIAL AREA)'
             and exists (select 1 from regexp_split_to_table(upper(e.name), '\s+') w where w <> '' and strpos(l.addr_estate_word, w) > 0)) typ
    from public.msme_leads l cross join c
    join public.industrial_estates e on e.name is not null
      and upper(e.name) ~ '(SIDCO|SIPCOT|INDUSTRIAL|ESTATE|EPZ|SEZ|EXPORT PROCESSING|INDL|TIDEL|ELCOT|GROWTH CENT)'
      and extensions.st_dwithin(c.g, e.centroid::extensions.geography, 15000)
    where l.pincode = p_pin and l.addr_estate_word is not null and l.estate_match_how is null),
  best as (
    select distinct on (lead_id) lead_id, osm_id, km, ov from cand
    where ov >= 1 or (typ and km <= 6) order by lead_id, (ov * 10 + case when typ then 5 else 0 end - km / 3) desc)
  update public.msme_leads l set estate_osm_id = b.osm_id,
    estate_match_how = (case when b.ov > 0 then 'name words match' else 'estate type match' end) || ', ' || round(b.km::numeric, 1) || ' km from pincode centre',
    verify_level = case when l.verify_level like 'L1 %' or l.verify_level like 'L2 %'
      then split_part(l.verify_level, ' ', 1) || '+E ' || substr(l.verify_level, length(split_part(l.verify_level, ' ', 1)) + 2) || ', estate located' else l.verify_level end
  from best b where l.lead_id = b.lead_id;
  get diagnostics n = row_count;
  return jsonb_build_object('estate_located', n);
end $$;

-- ---------- prelim grade before Google (v3): decides who gets a Places check ----------
create or replace function public.sc_stage_prelim(p_pin text) returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.msme_leads set
    prelim_score = coalesce(base_score, 0) + coalesce(registry_points, 0) + case when estate_osm_id is not null then 2 else 0 end,
    verified_score = coalesce(base_score, 0) + coalesce(registry_points, 0) + case when estate_osm_id is not null then 2 else 0 end,
    google_points = null, roof_points = null,
    verified_grade = case when verify_level like 'X %' then 'X'
      when coalesce(base_score, 0) + coalesce(registry_points, 0) + case when estate_osm_id is not null then 2 else 0 end >= 14 then 'VA'
      when coalesce(base_score, 0) + coalesce(registry_points, 0) + case when estate_osm_id is not null then 2 else 0 end >= 11 then 'VB'
      when coalesce(base_score, 0) + coalesce(registry_points, 0) + case when estate_osm_id is not null then 2 else 0 end >= 8 then 'VC' else 'VD' end
  where pincode = p_pin;
  return (select jsonb_build_object('VA', count(*) filter (where verified_grade = 'VA'), 'VB', count(*) filter (where verified_grade = 'VB'))
          from public.msme_leads where pincode = p_pin);
end $$;

-- leads that need a Google Places check (new, or past the 30-day limit)
create or replace function public.sc_places_todo(p_pin text, p_limit int) returns table(lead_id bigint, enterprise_name text, pincode text, lat double precision, lng double precision)
language sql stable set search_path = '' as $$
  select l.lead_id, l.enterprise_name, l.pincode, p.lat, p.lng from public.msme_leads l join public.pincodes p using (pincode)
  left join public.google_place_checks g on g.lead_id = l.lead_id
  where l.pincode = p_pin and l.verified_grade in ('VA','VB') and l.enterprise_name is not null and (g.lead_id is null or g.refresh_by <= current_date)
  order by l.prelim_score desc, l.lead_id limit p_limit
$$;

-- ---------- roofs: pair each Google-located lead with its roof (v5) ----------
create or replace function public.sc_stage_roofs(p_pin text) returns jsonb language plpgsql set search_path = '' set statement_timeout = '60s' as $$
declare n int;
begin
  delete from public.lead_roofs lr using public.msme_leads l where lr.lead_id = l.lead_id and l.pincode = p_pin;
  with pts as (
    select g.lead_id, g.place_id, extensions.st_setsrid(extensions.st_makepoint(g.lng, g.lat), 4326)::extensions.geography gp
    from public.google_place_checks g join public.msme_leads l on l.lead_id = g.lead_id
    where l.pincode = p_pin and (g.match like 'found%' or g.match like 'possible%') and g.lat is not null),
  near as (
    select distinct on (p.lead_id) p.lead_id, r.roof_id, extensions.st_distance(p.gp, r.geom::extensions.geography) d, 'nearest roof within 60 m' how
    from pts p join public.roofs r on extensions.st_dwithin(p.gp, r.geom::extensions.geography, 60)
    order by p.lead_id, extensions.st_distance(p.gp, r.geom::extensions.geography)),
  wide as (
    select distinct on (p.lead_id) p.lead_id, r.roof_id, extensions.st_distance(p.gp, r.geom::extensions.geography) d, 'largest roof within 110 m (check)' how
    from pts p join public.roofs r on extensions.st_dwithin(p.gp, r.geom::extensions.geography, 110)
    where not exists (select 1 from near n where n.lead_id = p.lead_id)
    order by p.lead_id, r.area_sqft desc)
  insert into public.lead_roofs(lead_id, roof_id, how_matched, distance_m)
  select lead_id, roof_id, how, round(d) from near union all select lead_id, roof_id, how, round(d) from wide;
  get diagnostics n = row_count;
  -- businesses sharing a roof (distinct Google places, across all pincodes)
  with s as (select lr.roof_id, count(distinct g.place_id) c from public.lead_roofs lr join public.google_place_checks g on g.lead_id = lr.lead_id
             where lr.roof_id in (select lr2.roof_id from public.lead_roofs lr2 join public.msme_leads l on l.lead_id = lr2.lead_id where l.pincode = p_pin)
             group by lr.roof_id)
  update public.lead_roofs lr set shared_by = s.c,
    how_matched = case when s.c > 1 and lr.how_matched not like '%shared by%' then lr.how_matched || '; shared by ' || s.c || ' businesses (multi-tenant?)' else lr.how_matched end
  from s where lr.roof_id = s.roof_id;
  return jsonb_build_object('roofs_paired', n);
end $$;

-- roofs that need a Google Solar API look-up
create or replace function public.sc_solar_todo(p_pin text, p_limit int) returns table(roof_id integer, lat double precision, lng double precision, area_sqft integer)
language sql stable set search_path = '' as $$
  select distinct r.roof_id, r.lat, r.lng, r.area_sqft from public.lead_roofs lr join public.msme_leads l on l.lead_id = lr.lead_id
  join public.roofs r on r.roof_id = lr.roof_id left join public.solar_insights s on s.roof_id = r.roof_id
  where l.pincode = p_pin and l.verified_grade in ('VA','VB') and r.area_sqft >= 10000
    and (s.roof_id is null or s.checked_on < current_date - case when coalesce(s.imagery_date, '9') < '2024' then 90 else 365 end)
  limit p_limit
$$;

-- ---------- finalize: Google + roof + satellite points, final grade (merge) ----------
create or replace function public.sc_stage_finalize(p_pin text) returns jsonb language plpgsql set search_path = '' set statement_timeout = '60s' as $$
begin
  update public.lead_roofs lr set planning_kwp = case
      when s.roof_id is null or s.note like 'Google measured a smaller%' or s.max_kwp is null then r.est_kwp
      else least(r.est_kwp, s.max_kwp) end
  from public.roofs r join public.msme_leads l on true left join public.solar_insights s on s.roof_id = r.roof_id
  where lr.roof_id = r.roof_id and l.lead_id = lr.lead_id and l.pincode = p_pin;

  with x as (
    select l.lead_id, l.prelim_score, l.verify_level vl, l.flags, l.mca_cin, g.match, g.business_status, r.area_sqft, lr.how_matched, coalesce(lr.shared_by, 1) shared, v.grade vis,
      (select c.status from public.mca_companies c where c.cin = l.mca_cin) mca_status
    from public.msme_leads l join public.google_place_checks g on g.lead_id = l.lead_id
    left join public.lead_roofs lr on lr.lead_id = l.lead_id left join public.roofs r on r.roof_id = lr.roof_id
    left join public.visual_reviews v on v.roof_id = lr.roof_id
    where l.pincode = p_pin and coalesce(l.verify_level, '') not like 'X %'),
  p as (
    select x.*,
      case when business_status = 'CLOSED_PERMANENTLY' and match not like 'not%' then -3 when match = 'found' then 2
           when match like 'found, other site%' then 1 when match like 'not found%' then -1 else 0 end gp
    from x),
  q as (
    select p.*,
      case when gp > 0 and area_sqft is not null then
        (case when area_sqft >= 50000 then 3 when area_sqft >= 10000 then 2 else 0 end) * (case when how_matched like 'nearest%' then 1 else 0.5 end) * (case when shared > 1 then 0.5 else 1 end)
      else 0 end
      + case when gp > 0 then (case vis when 'Prime' then 2 when 'Good' then 1 when 'Already solar' then -3 when 'Not a target' then -4 else 0 end) else 0 end rp
    from p)
  update public.msme_leads l set google_points = q.gp, roof_points = q.rp, verified_score = q.prelim_score + q.gp + q.rp,
    flags = nullif(concat_ws('; ', l.flags, case when q.gp = -3 then 'Google: permanently closed' end,
              case when q.gp > 0 and q.vis in ('Already solar','Not a target') then 'Satellite: ' || lower(q.vis) end), ''),
    verify_level = case when q.gp >= 1 and q.vis in ('Prime','Good') then 'L4 Satellite-checked (' || q.vis || ')'
                        when q.gp >= 1 then 'L3 Google-confirmed' || case when q.rp >= 2 then ' + roof matched' else '' end || case when q.mca_status = 'Active' then ' (MCA active)' else '' end
                        when q.gp = -3 then 'X? Closed on Google' else l.verify_level end,
    verified_grade = case when l.verify_level like 'X %' then 'X'
      when q.gp = -3 and (q.prelim_score + q.gp + q.rp) >= 12 then 'XG'
      when q.gp = -3 then (case when q.prelim_score + q.gp + q.rp >= 8 then 'VC' else 'VD' end)
      when q.prelim_score + q.gp + q.rp >= 15 then 'VA' when q.prelim_score + q.gp + q.rp >= 12 then 'VB'
      when q.prelim_score + q.gp + q.rp >= 8 then 'VC' else 'VD' end
  from q where l.lead_id = q.lead_id;
  return (select jsonb_build_object('VA', count(*) filter (where verified_grade = 'VA'), 'VB', count(*) filter (where verified_grade = 'VB'),
            'closed_on_google', count(*) filter (where verified_grade = 'XG'), 'roofs_10k', count(*) filter (where lr.lead_id is not null))
          from public.msme_leads l left join public.lead_roofs lr on lr.lead_id = l.lead_id and lr.roof_id in (select roof_id from public.roofs where area_sqft >= 10000)
          where l.pincode = p_pin);
end $$;

-- ---------- queue ----------
-- take the next job (or keep the running one) for a few minutes so two workers never run the same job
create or replace function public.sc_claim_job() returns setof public.pipeline_queue language sql set search_path = '' as $$
  update public.pipeline_queue q set status = 'running', locked_until = now() + interval '3 minutes', started_at = coalesce(q.started_at, now()), updated_at = now()
  where q.id = (select id from public.pipeline_queue where status in ('running','queued') and (locked_until is null or locked_until < now())
                order by (status = 'running') desc, created_at limit 1 for update skip locked)
  returning q.*
$$;
create or replace function public.sc_enqueue(p_pin text, p_by text) returns bigint language sql set search_path = '' as $$
  insert into public.pipeline_queue(pincode, requested_by) values (p_pin, p_by)
  on conflict (pincode) where status in ('queued','running','paused') do update set requested_by = public.pipeline_queue.requested_by
  returning id
$$;
-- pincodes whose Google checks are past 30 days, most valuable first, within what the free tier allows this month
create or replace function public.sc_enqueue_due(p_max int) returns int language plpgsql set search_path = '' as $$
declare left_calls int; n int := 0; r record;
begin
  select coalesce(c.free_cap - coalesce(u.calls, 0), c.free_cap) into left_calls from public.api_caps c
    left join public.api_usage u on u.sku = c.sku and u.month = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM') where c.sku = 'places_text_search_pro';
  for r in select p.pincode, count(*) due from public.google_place_checks g join public.msme_leads l using (lead_id) join public.pincodes p using (pincode)
           where g.refresh_by <= current_date and not exists (select 1 from public.pipeline_queue q where q.pincode = p.pincode and q.status in ('queued','running','paused'))
           group by p.pincode, p.price_exclusive order by p.price_exclusive desc nulls last loop
    exit when n >= p_max or r.due > left_calls;
    perform public.sc_enqueue(r.pincode, 'schedule'); left_calls := left_calls - r.due; n := n + 1;
  end loop;
  return n;
end $$;

do $$ declare f text; begin
  foreach f in array array['sc_charge(text,integer)','sc_stage_grade(text)','sc_stage_registry(text)','sc_stage_estate(text)','sc_stage_prelim(text)',
    'sc_places_todo(text,integer)','sc_stage_roofs(text)','sc_solar_todo(text,integer)','sc_stage_finalize(text)','sc_claim_job()','sc_enqueue(text,text)','sc_enqueue_due(integer)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop; end $$;
