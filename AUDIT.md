# SolarCircle buyer-licence audit (Phase 1, read-only)

Date: 2026-12-11. Branch `harden/p1-critical-fixes` at `8956a7b`.

How this was produced. I read the repository. I ran read-only SQL against the **preview** project `sdqviulivyswrasldkgs` only. I did not connect to production (`ocxlnsubntsrmexxpqwr`). Every number below is from preview. The audit did not change any code or data.

> **Caveat that applies throughout.** Preview and production are not guaranteed to match (`supabase/README.md:15-24`). There is no migration ledger: SQL files are applied by hand. Preview has migrations 06, 08 and 13. It does not have 05, 09, 09b, 09c, 10, 11 or 12; for example, the CRM tables (`contacts` etc.) do not exist on preview. Production's state for 08–14 is **unknown**. Re-run the SQL in §5 against production (read-only) before quoting any figure to the buyer.

---

## 1. Inventory

### 1.1 Routes

| Route | Access | Purpose | Gate (file:line) |
|---|---|---|---|
| `/` | public | Landing page, territory map/list, sample lead, FAQ | none. Aggregates only (`app/page.tsx:14`) |
| `/p/[pincode]` | public; leads only for seat holders/admin | Pincode stats, roof map, lead table, reserve form | `canSeePincode` `app/p/[pincode]/page.tsx:35,38`. **Roof points (Open Buildings, ≥10k sq ft) are sent to everyone**: `:38`, `lib/data.ts:51-54` |
| `/p/[pincode]` action `reserve` | public | Reservation request (name, phone, email) | IP rate limit `app/p/[pincode]/actions.ts:18-34` |
| `/leads/[id]` | seat holders/admin | Full lead detail, imagery, verifications | `app/leads/[id]/page.tsx:28-35`. Non-subscribers see "locked" but learn the lead exists and its pincode |
| `/leads/[id]` action `submitVerification` | seat holders | Manual solar check | `app/leads/[id]/actions.ts:13-18` |
| `/t/[token]` | **public with token** | Expo trial: up to 3 leads shared by link | token + expiry `app/t/[token]/page.tsx:170-173`, `13_expo_trials.sql` |
| `/join?t=` | public with token | Follow-up request from a trial | `app/join/page.tsx:20-25` |
| `/login` | public | Magic link (`signInWithOtp`) | **creates any user who enters an email** (`app/login/page.tsx:18`; `shouldCreateUser` defaults to true) |
| `/auth/callback`, `/auth/signout` | — | Session exchange / sign-out | `app/auth/callback/route.ts` |
| `/onboarding` | signed in, no org | **Self-serve organisation creation** | `app/onboarding/actions.ts:17-45` |
| `/account` | signed in | Seats, requests, team; owner invites members | `app/account/page.tsx:11`, `app/account/actions.ts:19-39` |
| `/crm/*` (7 pages) | signed-in org members | CRM pipeline/contacts/tasks | `getViewer` + `requireOrgRole`. **The tables are not on preview** |
| `/admin` | platform admin | Orgs, seats, reservations, pipeline, Google usage | `app/admin/page.tsx:13`; actions use `requirePlatformAdmin` (`app/admin/actions.ts:6`) |
| `/api/export?pincode=` | seat holders/admin | CSV of one pincode | `app/api/export/route.ts:24-27`, daily quota `:29-39` |
| `/robots.txt`, `/sitemap.xml` | public | SEO | `app/robots.ts`, `app/sitemap.ts` |

### 1.2 Tables (preview row counts, exact unless marked ≈)

| Table | Rows | Key columns | Defined in |
|---|---|---|---|
| `msme_leads` | 478,497 (8,312 VA/VB; 513 X/XG) | lead_id, enterprise_name, pincode, district, nic_code, activity, address, mca_cin, verified_grade/score | `01_schema.sql:63` |
| `mca_companies` | 255,212 | cin, name, status, paidup_lakh, registered_address | `01_schema.sql:21` |
| `pincodes` | 385 | pincode, corporation, post_offices, lat/lng, how_assigned, tier, price_* | `01_schema.sql:5` |
| `roofs` | 67,370 | roof_id, lat/lng, area_sqft, est_kwp, confidence, industrial_estate | `01_schema.sql:44` |
| `lead_roofs` | 5,431 | lead_id, roof_id, how_matched, distance_m, planning_kwp | `01_schema.sql:116` |
| `google_place_checks` | 12,359 | lead_id, match, place_id, business_status, primary_type, name, address, lat/lng, checked_on, refresh_by, candidates | `01_schema.sql:98`, `03_pipeline.sql:39` |
| `solar_insights` | 1,343 | roof_id, imagery_date, max_kwp, kwh_ac_year_est, sunshine_hours, … | `01_schema.sql:126` |
| `visual_reviews` | 65 | roof_id, grade, existing_solar, reviewer, reviewed_on | `01_schema.sql:145` |
| `imagery_records` | 2,751 (1,343 Google Solar) | roof_id, source, imagery_date, view_url | `01_schema.sql:157` |
| `industrial_estates` | 2,677 | osm_id, name, geom | `01_schema.sql:35` |
| `roof_footprints` | 4,268 | roof_id, footprint geom, area_m2, source_id | `14_rooftop_imagery.sql:70` |
| `roof_sources`, `roof_images` (0), `roof_detections`, `lead_roof_links`, `roof_ingest_tasks` (≈4,268) | — | imagery platform | `14_rooftop_imagery.sql` |
| `udyam_raw` | 0 (staging, cleared after grading) | pincode, enterprise_name, address, activities | `03_pipeline.sql:41` |
| `nic_power` | 24 | nic2 → points (1–3) | `03_pipeline.sql:46` |
| `organizations` | 0 | id, name, phone, gstin | `00b_tenant_tables.sql:63` |
| `members` | 1 | user_id, org_id, email, role | `00b_tenant_tables.sql:71` |
| `subscriptions` | 0 | org_id, pincode, seat, price_monthly, status | `00b_tenant_tables.sql:79` |
| `reservation_requests` | 1 | company, contact_name, phone, email, message, source, trial_share_id | `00b_tenant_tables.sql:91`, `13_expo_trials.sql` |
| `trial_shares` | 1 | token, pincode, lead_ids, phone, company, contact_name, sent_by | `13_expo_trials.sql:89` |
| `audit_log` | 3 | actor_email, action, org_id, target, detail | `08_platform_auth_foundation.sql:189` |
| `lead_verifications` | 0 | lead_id, verdict, checked_by_email | `05_verifications.sql:4` (not in preview file list, but table present) |
| `pipeline_queue/jobs/runs/settings`, `api_caps`, `api_usage`, `rate_limits` | small | ops | `03_pipeline.sql`, `06_rate_limits.sql` |
| Views: `app_leads`, `lead_cards`, `google_checks_due`, `lead_roof_all`, `roof_image_current`, `roof_imagery_timeline`, `roof_solar_retention` | — | all `security_invoker=true` (verified) | `00_dashboard_views.sql`, `01_schema.sql`, `14_…` |
| MV: `pincode_stats` | 385 | aggregates + `price_exclusive/shared` | `00_dashboard_views.sql:93` |

Production row counts: **unknown**. To get them, run the counts query from §5.0 there (read-only).

### 1.3 Pipelines and scripts

| Pipeline | Source | Where |
|---|---|---|
| Edge function `pipeline-worker`: stages udyam → grade → registry → estate → prelim → places → roofs → solar → finalize → stats | data.gov.in Udyam resource `8b68ae56-…` (`index.ts:79`); Google Places Text Search (`:118`); Google Solar buildingInsights (`:164`) | `supabase/functions/pipeline-worker/index.ts`, SQL stages in `03_pipeline.sql` |
| pg_cron: worker poke every minute; nightly `sc_enqueue_due(5)` re-queues pincodes whose Google checks are due | — | `04_schedule.sql:12-13` |
| Rooftop imagery ingest (Open Buildings footprints) | Google Open Buildings v3 | `lib/imagery/*.ts` (`open-buildings.ts`, `import-footprints.ts`, `ingest.ts`) |
| **Initial bulk load** of `msme_leads` (478k), `mca_companies` (255k), `roofs` (67k), `industrial_estates`, `visual_reviews` | Udyam/MCA (data.gov.in), Open Buildings, OSM, Bing aerial manual review | **unknown: no loader script is in this repo.** Every date column on preview is `2026-11-28`, which suggests a single import stamp, not per-record check dates |

### 1.4 External APIs and keys

| API | Used by | Key location |
|---|---|---|
| Supabase | app + worker | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (`.env.local`, Vercel env); worker uses `SUPABASE_SECRET_KEYS`/`SUPABASE_SERVICE_ROLE_KEY` (edge secrets) |
| data.gov.in | worker | `DATA_GOV_API_KEY` (edge secret) |
| Google Places API (New), Google Solar API | worker | `GOOGLE_MAPS_API_KEY` (edge secret) |
| Google Maps Embed | `components/Satellite.tsx:1`, `app/t/[token]/page.tsx:28` | `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY` (public by design; must be referrer-restricted, status **unknown**) |
| OpenFreeMap tiles | map | `NEXT_PUBLIC_MAP_STYLE`, no key |
| Supabase Auth email (magic link) | login | Supabase project settings (SMTP provider **unknown**) |
| Worker auth | cron → edge function | `pipeline_settings.worker_token` (`03_pipeline.sql:62`); function deployed with JWT verification off (`supabase/README.md`) |

---

## 2. Data provenance (columns a buyer would receive)

The base is `app_leads` (`00_dashboard_views.sql:28-85`) plus the CSV columns (`app/api/export/route.ts:42-43`).

| Column | Source | Licence / flag |
|---|---|---|
| lead_id | derived (ours) | — |
| enterprise_name, address, district, activity, nic_code, udyam_registered_on | Udyam via data.gov.in | Government Open Data Licence – India (attribution). ⚠ **personal data risk** (§3) |
| pincode, corporation | Udyam pincode; corporation **derived by us** | grouping errors, see §5 |
| verified_grade, verified_score, verify_level, flags, addr_estate_word | derived (ours) | inputs include Google Places → ⚠ derived-from-Google |
| mca_cin, mca_name, mca_status, paidup_lakh, incorporated_on, mca_address | MCA company master via data.gov.in | GODL-India. mca_address is a registered office (may be a residence for small firms) |
| industrial_estate | OpenStreetMap | ⚠ **ODbL share-alike**: a delivered database containing it is a derivative database |
| roof_zone (`roofs.industrial_estate`) | OSM join on Open Buildings roofs | ⚠ ODbL |
| google_match, google_status, google_type, place_id, google_checked_on, google_refresh_by | Google Places | ⚠ **Google Maps Platform content.** Only place_id may be stored indefinitely; the rest is 30-day cache (`01_schema.sql:97`). Redistribution to a third party is restricted by the Maps Platform terms. Not in the current CSV, but in `app_leads` |
| google_place_checks.name/address/lat/lng/candidates | Google Places | ⚠ raw Google content; 8,533 rows hold it |
| roof_id, roof_lat, roof_lng, roof_sqft, roof_est_kwp | Google Open Buildings v3 + derived kWp | CC BY 4.0 (attribution required) |
| roof_how, roof_distance_m, roof_shared_by | derived (matching used Google Places locations) | ⚠ derived-from-Google |
| planning_kwp | derived: "lower of our estimate and Google Solar max layout" (`01_schema.sql:122`) | ⚠ **partly Google Solar** where the Solar value was lower. `docs/GOOGLE_SOLAR_COMPLIANCE.md:56` mentions "10 Google-capped values" |
| solar_imagery, solar_roof_m2, solar_max_kwp, kwh_ac_year_est, sunshine_hours, solar_note | Google Solar API | ⚠ **raw Solar API content**, 30-day cache (Service Specific Terms 21.2, `14_rooftop_imagery.sql:47-54`). **kwh_ac_year_est and solar_imagery are in the current CSV export** |
| satellite_grade, existing_solar, building_seen, satellite_note, reviewed_on | manual review (ours) of "Bing aerial" imagery (`imagery_records.source`) | ⚠ Bing/Microsoft imagery terms for derived observations: **unknown** |
| imagery_records.view_url | links to Google / Bing / Open Buildings | link only; Google rows are Google content |
| roof footprint geometry | Open Buildings v3 | CC BY 4.0 |
| pincode post_offices, lat/lng | **unknown** (likely India Post pincode directory via data.gov.in; not documented) | — |
| tier, price_* | ours | internal pricing; remove from the portal |

**Summary.** Lead identity and company facts (Udyam, MCA) are deliverable with attribution. Roof geometry (Open Buildings) is deliverable with CC BY attribution. OSM estate names make the delivered set ODbL. Every Google Places and Solar API column should be excluded by default, including `planning_kwp` where it was Google-capped and all the "found on Google" status columns.

---

## 3. Personal data (DPDP Act 2023)

| Field | Stored | Displayed | Exported |
|---|---|---|---|
| `msme_leads.enterprise_name` | `01_schema.sql:65` | lead pages, CRM | CSV (`route.ts:42`) | Many Udyam units are proprietorships, **named after an individual**. Count: unknown. Needs a heuristic (e.g. `is_company_name = false`, column exists at `01_schema.sql:76`) |
| `msme_leads.address`, `mca_companies.registered_address` | `01_schema.sql:72,28` | lead page | CSV (`address`) | May be a home address for home-based units |
| `reservation_requests.contact_name, phone, email, message` | `00b_tenant_tables.sql:91` | `/admin` (`app/admin/page.tsx:41`) | no | EPC contacts. **Not part of the buyer dataset; must not be sold** |
| `trial_shares.phone, company, contact_name` | `13_expo_trials.sql:89` | none since `/booth` was removed | no | Expo visitor WhatsApp numbers |
| `members.email`, `audit_log.actor_email`, `lead_verifications.checked_by_email` | `00b…:71`, `08…:189`, `05…:4` | `/account`, `/admin` | no | User accounts |
| `organizations.phone, gstin` | `00b…:63` | `/admin` | no | Business data |
| `google_place_checks.name/address` | `01_schema.sql:106-107` | no | no | Google content (see §2) |
| `pipeline_queue.requested_by`, `rate_limits.ip` | `03_pipeline.sql:53`, `06_rate_limits.sql` | `/admin` | no | IP addresses are personal data |
| `visual_reviews.reviewer` | `01_schema.sql:153` | unknown | no | reviewer name |

Decision needed (yours, with counsel): whether Udyam proprietor names and addresses may be licensed to a third party, and under what notice. The data is publicly available, but DPDP's exemption for publicly available data (s.3(c)(ii)) applies only to data the data principal made available, or that is published under a legal obligation. Whether Udyam qualifies is a legal question; I have not assumed an answer.

---

## 4. Security gaps

| # | Finding | Evidence |
|---|---|---|
| S1 | **Self-serve signup.** Anyone can get an account by magic link; a `members` row is auto-created (role `buyer`), and they can create their own org. | `app/login/page.tsx:18`, `lib/viewer.ts:63-75`, `app/onboarding/actions.ts:17` |
| S2 | RLS is on for all 33 tables, but 28 have **no policies** (deny-all to anon/authenticated). Access then depends on the app's server-side gates plus the service-role key. Defence in depth is weak: one missed check in a server component exposes everything. | preview catalog; Supabase advisor `rls_enabled_no_policy` |
| S3 | Table-level **GRANTs to anon/authenticated on lead tables** (`msme_leads`, `roofs`, `google_place_checks`, …): SELECT is true for anon. Safe only while RLS stays on. | preview `has_table_privilege` |
| S4 | `pincode_stats` materialized view is **readable by anon via REST** (MVs have no RLS). It exposes aggregates **and `price_exclusive/price_shared`**. | `00_dashboard_views.sql:182-183`; advisor `materialized_view_in_api` |
| S5 | `is_org_member`, `has_org_role` SECURITY DEFINER functions are executable by **anon** (low impact; they return a boolean for the caller). | advisor `anon_security_definer_function_executable` |
| S6 | Service-role key client-side: **not found.** `db()` is `server-only` (`lib/supabase/admin.ts:1`); the key-shape guard refuses secret keys in the publishable var (`lib/supabase/keys.ts`). | — |
| S7 | Public API returning lead data without auth: **none found.** `/api/export` checks the seat (`route.ts:24-27`). `/t/[token]` returns up to 3 leads to anyone holding an unexpired token (by design). | — |
| S8 | Secrets in repo/history: **none found.** Two key-like strings in git history are placeholder fixtures in a redaction test (`lib/__tests__/imagery.test.ts:208-210`). `.env.local` is ignored. `.env.example` is committed with the **production project URL and publishable key** (public by design, but it names the production project). | `.env.example:2-3` |
| S9 | Export rate limit exists (10/day/user, 2,000 rows) but is **not atomic** (read then upsert), so parallel requests can exceed it. No per-org limit, no watermark. | `app/api/export/route.ts:33-39`, `lib/export-policy.ts:9-10` |
| S10 | Admin protection: `ADMIN_EMAILS` env **or** a `members` row with role `admin` and `org_id` NULL. Sign-in is a magic link only: no MFA and no session timeout beyond Supabase defaults. | `lib/viewer.ts:16-20,101-103` |
| S11 | CORS: no custom CORS on Next routes (same-origin). Supabase REST is reachable with the publishable key (normal); protection rests on RLS (S2/S3). | `next.config.ts` |
| S12 | Storage: one bucket, `roof-imagery`, **private**, with no storage policies (service role only). | preview `storage.buckets` |
| S13 | Edge function `pipeline-worker` has **JWT verification off** and relies on the `x-worker-token` header. Token strength is fine (24 random bytes), but anyone with it can trigger paid Google calls. | `supabase/README.md`, `03_pipeline.sql:62` |
| S14 | Leaked-password protection disabled (only matters if passwords are enabled). | advisor `auth_leaked_password_protection` |
| S15 | `/leads/[id]` tells a non-subscriber that the lead id exists and which pincode it is in (enumeration). | `app/leads/[id]/page.tsx:27-35` |
| S16 | No migration ledger; production schema state for 08–14 is unknown. | `supabase/README.md:15-24` |

---

## 5. Data quality (preview results)

**5.0 Row counts.** Run the same query against production:

```sql
select (select count(*) from msme_leads) msme, (select count(*) from msme_leads where verified_grade in ('VA','VB')) va_vb,
 (select count(*) from msme_leads where verified_grade in ('X','XG')) closed, (select count(*) from pincodes) pins,
 (select round(sum(planning_kwp)/1000,1) from pincode_stats where price_exclusive is not null) mwp;
```

| Check | Result (preview) | SQL |
|---|---|---|
| Landing stats (8,312 / 385 / 164.2 MWp / 513 closed) | **match**: 8,312 / 385 / 164.2 / 513 | query above |
| Duplicate company name within a pincode | 0 | `select lower(trim(enterprise_name)), pincode from app_leads group by 1,2 having count(*)>1;` |
| Same MCA CIN on several leads | **90 CINs** | `select mca_cin from app_leads where mca_cin is not null group by 1 having count(*)>1;` |
| Several leads on the same roof / same coordinates | **621 roofs** | `select roof_id from app_leads where roof_id is not null group by 1 having count(*)>1;` |
| 600026 (Vadapalani) grouping | **confirmed wrong**: corporation = Avadi | `select * from pincodes where pincode='600026';` |
| Pincodes assigned by "nearest of Chennai/Avadi/Tambaram" | **120** (same rule as 600026; all need review) | `select how_assigned, count(*) from pincodes group by 1;` |
| Null capacity (`planning_kwp`) | **3,807 of 8,312** (no matched roof) | `select count(*) from app_leads where planning_kwp is null;` |
| Zero capacity | 0 | `… where planning_kwp = 0` |
| No Solar API data | 7,170 | `… where solar_max_kwp is null` |
| No visual review | 8,242 (only 70 reviewed) | `… where reviewed_on is null` |
| Verification dates | All Google, MCA, Solar and visual dates are **2026-11-28**. That looks like an import stamp, so true per-record check dates are **unknown**. There is no per-lead `last_verified_at` column. | `select min(checked_on), max(checked_on) from google_place_checks;` (same for `mca_companies.pulled_on`, `solar_insights.checked_on`) |
| Stale (> 30 days) | 0 today. **All 12,359 Google checks and 1,343 Solar rows expire together on 2026-12-28.** | `select count(*) from google_place_checks where refresh_by <= current_date;` / `roof_solar_retention where overdue` |
| Closed companies still in VA/VB | **44 Google CLOSED_PERMANENTLY, 203 CLOSED_TEMPORARILY**. Grade XG ("closed on Google") was not applied to them. MCA non-active in VA/VB: 0 | `select google_status, count(*) from app_leads where google_status like 'CLOSED%' group by 1;` |
| Already-solar in VA/VB | 9 | `… where existing_solar ilike 'yes%'` |
| Not found on Google but VA/VB | 1,616 | `… where google_match not like 'found%' or google_match is null` |
| Lead corporation ≠ pincode corporation | 0 | `select count(*) from msme_leads l join pincodes p using(pincode) where l.verified_grade in ('VA','VB') and l.corporation is distinct from p.corporation;` |

---

## 6. Buyer fit (offtaker targeting for a 40–150 MW open-access/group-captive park)

| Field the buyer needs | Have it? | How it could be added | Source availability |
|---|---|---|---|
| Sanctioned load / contract demand | no | TANGEDCO/TNPDCL HT consumer data | **unknown**. I know of no public bulk dataset; it would need consumer consent or the buyer's own discom relationship |
| HT vs LT connection | no | same as above; a weak proxy from paid-up capital + NIC + roof size | proxy only; true status **unknown** |
| Electricity consumption / bill size | no | consumer-provided bills; a modelled estimate from NIC intensity × size proxy (must be labelled "estimate") | no public source known |
| Industry energy intensity | **partial**: `nic_code` per lead plus a 3-level `nic_power` table (`03_pipeline.sql:46-47`), used only in scoring | map NIC 2-digit to published sector intensity (e.g. BEE/PAT sector data, ASI fuel & electricity consumed by NIC) | ASI unit-level data exists via MoSPI (licensing **unknown**); PAT covers designated consumers only |
| Decision-maker name/role | no | MCA director data (DIN) via MCA21 paid services or licensed aggregators | available commercially; DPDP applies (personal data) |
| Distance to park / substation | no (we have roof lat/lng for 5,431 leads; pincode centroids for all) | PostGIS distance once the buyer gives the park location; substation locations from OSM `power=substation` | OSM: available (ODbL). TANTRANSCO substation list: **unknown** |
| District | **yes**: `msme_leads.district`, 0 nulls | — | Udyam |
| Company size / financial health | partial: `paidup_lakh`, `mca_status` | MCA financials (paid) | commercial |
| Open-access eligibility (≥1 MW in TN; GEOA rules lowered thresholds) | no | derived from sanctioned load (above) | depends on load data |

Bottom line: today's dataset is roof-centred (rooftop EPC product). For an offtaker buyer, the decisive fields (HT status, contract demand, consumption) are **not** in the data, and I have no confirmed source for them.

---

## 7. Handover gaps

| Item | State |
|---|---|
| Data dictionary | **missing**. Column comments exist only inline in SQL (`01_schema.sql`) |
| Export formats | CSV for one pincode at a time (`/api/export`); no XLSX, no whole-scope export, no watermark |
| Refresh workflow | exists: pg_cron + edge worker re-checks Google data at 30 days (`04_schedule.sql`). Udyam/MCA re-pull: only via a per-pincode job; **no whole-dataset refresh or change log** |
| Setup docs | `README.md`, `supabase/README.md`; no single runbook for a fresh environment |
| Seed script | `supabase/demo/seed_expo_demo.sql` (expo demo only). **No loader for the base dataset** (see §1.3) |
| Migration ledger | none (S16) |
| Infra ownership | Supabase org/project owner, Vercel project owner, domain registrar, Google Cloud billing account, data.gov.in key holder: **unknown from the repo; you must confirm** |
| Expo leftovers | `/t/[token]`, `/join`, `trial_shares`, `lib/trial*.ts`, demo seed, `docs/EXPO_*.md` |

---

## 8. Prioritised gap list

| # | Gap | Severity | Effort | Fix |
|---|---|---|---|---|
| 1 | Google Places/Solar content in the deliverable (incl. CSV `kwh_ac_year_est`, `solar_imagery`, Google-capped `planning_kwp`) | **blocker** | S | `EXCLUDED_FIELDS` default list; exclude from portal + export; recompute capacity from our own estimate only |
| 2 | Legal basis to license Udyam names/addresses (DPDP) + GODL attribution + OSM ODbL obligations | **blocker** | — (legal) | Counsel review; decide whether to drop proprietor names or OSM fields |
| 3 | Buyer-critical fields missing (HT status, contract demand, consumption) | **blocker for fit** | L | Agree with the buyer what is sold; label any modelled value as an estimate; no invented source |
| 4 | Self-serve signup and org creation | high | S | `shouldCreateUser:false`, invite-only, remove `/onboarding` from the portal path |
| 5 | Production schema state unknown; no migration ledger | high | M | Read-only catalog diff of production vs preview before Phase 2 migrations |
| 6 | 600026 + 120 "nearest of" Chennai metro pincodes possibly mis-grouped | high | M | Re-assign using the India Post office → district/taluk mapping; review list |
| 7 | 247 Google-closed companies still VA/VB | high | S | Re-grade (XG for CLOSED_PERMANENTLY; flag temporary). **Ask before running on production** |
| 8 | All Google/Solar caches expire on 2026-12-28 | high | S | Refresh or purge before then (`docs/GOOGLE_SOLAR_COMPLIANCE.md:56`) |
| 9 | Deny-all RLS with no policies; anon grants on lead tables; anon-readable `pincode_stats` with prices | high | M | Licence-scoped SELECT policies for the portal; revoke anon grants; move MV out of the API or revoke anon |
| 10 | No per-record verification dates (all 2026-11-28) | medium | M | Add `last_verified_at` per source; be honest in the portal ("imported 2026-11-28") |
| 11 | 90 duplicate CINs, 621 shared roofs | medium | S | Dedupe rule per CIN; flag shared roofs instead of double-counting kWp |
| 12 | 3,807 leads (46%) with no capacity estimate | medium | — | Show "no roof matched" rather than 0; for an offtaker this matters less |
| 13 | Export: not atomic, no watermark, per-pincode only | medium | M | Atomic RPC counter, canary row + buyer id column, scope-wide CSV/XLSX |
| 14 | No data dictionary, refresh log, base-data loader | medium | M | Generate a dictionary from the schema + this provenance table; add a `refresh_log` |
| 15 | Admin: magic link only, no MFA/session timeout | medium | S | Supabase MFA for owner; shorter JWT expiry/inactivity timeout |
| 16 | Worker JWT off (token header) | low | S | Keep, but rotate `worker_token` at handover |
| 17 | `/leads/[id]` enumeration, `/p/[pincode]` public roof points | low | S | 404 for non-licensed; aggregate-only public pages |
| 18 | `.env.example` names the production project | low | S | Replace with placeholders |
| 19 | Expo leftovers (trials, demo seed, docs) | low | S | Remove or archive |

---

### Things only you can answer or do
- Who owns the Supabase org/project, the Vercel project, the domain, the Google Cloud billing account and the data.gov.in key? Each needs a transfer-or-retain decision.
- Legal review: DPDP for Udyam individual names, Google Maps Platform terms, ODbL, GODL attribution.
- Whether I may run read-only checks on **production** to confirm the counts and schema state (my standing rule is preview only).
- Which buyer-fit fields the deal promises (§6). Some have no source I can confirm.

---

## Current state – 2026-12-11

Read-only. No code, data or config was changed. Production SQL ran inside `begin transaction read only` (confirmed `transaction_read_only = on`). Anonymous probes were GETs only. One probe attempt that included RPC POSTs (`sc_enqueue`, `refresh_pincode_stats`) was **blocked before it ran**. That was correct: those calls would write if they executed. It was retried as GETs only.

### Most important finding first

> **Update (later on 2026-12-11):** the project URL is **https://solar-circle.vercel.app**. It serves the merged `master` code, also uses the **preview** Supabase project, and was built with `NEXT_PUBLIC_SITE_URL=http://localhost:3000`, which sent sign-in links, `robots.txt` and the sitemap to localhost. Fixed in code by `lib/site.ts`; set the Vercel variable too. Read `solarcircle-preview.vercel.app` below as the older deployment.

**The live site does not use the production database.** The only deployment found, `https://solarcircle-preview.vercel.app` (Vercel project `solarcircle-preview`), has the **preview** Supabase project `sdqviulivyswrasldkgs` compiled into its login bundle. Production `ocxlnsubntsrmexxpqwr` is not served by any site I could find. `solarcircle.pro` does not resolve, and `solarcircle.vercel.app` is an unrelated site ("Clearer energy choices"). Today's demo therefore runs on **preview** data and schema.

### Check table

| Check | Preview (`sdqv…`) | Production (`ocxl…`) | Status | Note |
|---|---|---|---|---|
| **Code** | | | | |
| Local branch / last commit | `harden/p1-critical-fixes` @ `8956a7b` | — | OK | `AUDIT.md` untracked; otherwise clean |
| Local vs remote | branch 1 ahead of `origin/harden/p1-critical-fixes` (8956a7b not pushed) | — | Issue | Local `master` is **6 behind** `origin/master` (`fd0a1dd`, merge of PR #1) |
| Commit live on Vercel | site still shows "Expo offer" ×6 and Claim my pincode, `/booth` exists ⇒ **before 8956a7b**; exact SHA unknown | no site found | Unknown | Vercel CLI not installed; see "How to check" below |
| `next build` (local) | passes; 22 routes | — | OK | Logs "auth lookup failed: Dynamic server usage … cookies" for `/login`, `/_not-found` during prerender. Caught in `lib/viewer.ts:40`, harmless, noisy |
| Dev "1 issue" badge | server log clean on `/`, `/login`, `/p/641021`, `/leads/1878` | — | Unknown | The badge is a **browser-console** issue (likely a hydration mismatch or client `console.error`). It needs a browser to identify; not captured |
| **Environment** | | | | |
| Local `.env.local` names | NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, ADMIN_EMAILS, NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY (**defined twice**), PREVIEW_SUPABASE_URL, PREVIEW_SUPABASE_SECRET_KEY, PREVIEW_DB_PASSWORD, MAIN_DB_PASSWORD, DISPOSABLE_SUPABASE_URL/POOLER_HOST/POOLER_PORT, DISPOSABLE_DB_PASSWORD, VERCEL_OIDC_TOKEN; commented-out prod block | — | Issue | Local points at **preview**. `NEXT_PUBLIC_SITE_URL=http://localhost:3000`. Missing vs code: `NEXT_PUBLIC_MAP_STYLE` (optional), `NEXT_PUBLIC_SALES_PHONE`, `NEXT_PUBLIC_SALES_WHATSAPP`, `EXPORT_DAILY_QUOTA`, `EXPORT_MAX_ROWS` (all have defaults) |
| Vercel preview / production env names | — | — | Unknown | Needs the Vercel CLI or dashboard |
| Live site → Supabase | **preview** | not used | Issue | see top |
| **Database** | | | | |
| Migration ledger | `14_rooftop_imagery` only | 7 entries: `solarcircle_schema_v1`, `fix_flagged_solar_and_lock_function`, `app_accounts_subscriptions_stats`, `app_leads_view_and_refresh_fn`, `refresh_fn_timeout`, `pipeline_in_postgres`, `pipeline_schedule` (all 2026-11-29) | Issue | Repo has no `supabase/migrations` folder; files are applied by hand |
| Repo migrations present | 05, 06, **08**, **13**, **14** (+ base) | 05, 06 (+ base 01/03/04) | Issue | Prod lacks 08 (`audit_log`, `is_org_member`, RLS policies), 11 (`sc_rate_limit_hit`), 13 (`trial_shares`), 14 (footprints). Neither has 09–12 (CRM tables) |
| pg_cron worker | **not installed** | `solarcircle-worker` every minute + `solarcircle-refresh-due` 20:40 UTC, both active | Issue | Preview has **no automatic refresh**; production does, but nothing reads production |
| VA/VB leads | 8,312 | 8,312 | OK | = landing |
| Pincodes | 385 | 385 | OK | = landing |
| Planning MWp | 164.2 | 164.2 | OK | = landing |
| Closed removed | 513 | 513 | OK | = landing |
| Google-closed still in VA/VB | 44 permanent + 203 temporary | 44 + 203 | Issue | same on both |
| Duplicate CINs | 90 | 90 | Issue | |
| Shared roofs | 621 | 621 | Issue | |
| Missing capacity | 3,807 (45.8%) | 3,807 (45.8%) | Issue | |
| Check dates | all 2026-11-28 | all 2026-11-28 | Issue | single import stamp |
| 600026 Vadapalani | Avadi | Avadi | Issue | 120 pincodes by "nearest of" rule: Chennai 76 / Avadi 19 / Tambaram 25 |
| Google Places rows (fetched → expires) | 12,359: 2026-11-28 → **2026-12-28** | same | Issue | 8,533 rows hold raw Google name/address/lat-lng |
| Google Solar rows | 1,343: 2026-11-28 → **2026-12-28** | same | Issue | |
| RLS on lead tables | on, 0 policies | on, 0 policies | OK* | *deny-all; relies on server gates |
| Table GRANTs to anon | SELECT on lead tables | SELECT **and INSERT** on every base table | Issue | blocked by RLS today; one RLS slip = open |
| `pincode_stats` anon-readable | **yes** (incl. prices) | no (401) | Issue (preview) | live site uses preview |
| `app_leads` anon | blocked by RLS (security_invoker) | 401 no grant | OK | |
| Anon REST probe, lead rows returned | not probed directly (same RLS) | 0 rows from `msme_leads`, `roofs`, `google_place_checks`, `solar_insights`, `mca_companies`, `pincodes`, `members`, `reservation_requests` | OK | |
| Signup open | yes (same app code) | **yes**: `disable_signup=false`, email provider on | Issue | anyone can create an account |
| Storage buckets | `roof-imagery` private | none | OK | |
| **Live site** (`solarcircle-preview.vercel.app`) | | | | |
| `/`, `/login`, `/p/*`, `/sitemap.xml`, `/robots.txt`, `/favicon.ico` | 200 | — | OK | |
| `/booth`, `/booth/followups`, `/admin`, `/account`, `/onboarding` | 200 then client redirect to `/login` | — | OK | `/booth` still deployed (title "Expo booth") |
| `/crm` anonymous | 200, renders "CRM" heading (sign-in prompt) | — | OK | |
| `/p/000000`, `/leads/1`, `/t/<bad>`, `/join` | **200** with "not found" content | — | Issue | soft 404s (status 200) |
| `/api/export` anonymous | 403 | — | OK | |
| `/nonexistent` | 404 | — | OK | |
| Anonymous: prices | **₹3,999 / ₹4,999 / ₹7,999 "Expo offer"** on `/`, ₹4,999 on `/p/641021` | — | Issue | today's commit removes them; not deployed |
| Anonymous: lead-level data | none on `/` or `/p/641021` (`enterprise_name` absent) | — | OK | `/p/641021` sends 173 Open Buildings roof points with lat/lng (roofs, not leads) |
| Anonymous: lead enumeration | `/leads/1878` says "This lead is locked … Reserve 641021"; a missing id says "This lead doesn't exist" | — | Issue | reveals which ids exist and their pincode |
| Console errors / broken assets / mobile viewport | — | — | Unknown | needs a browser; all JS chunks fetched returned content (≈485 KB) |
| **Accounts** | | | | |
| Users | 1 member row | **1 auth user = you** (admin, org NULL, last sign-in 2026-12-02) | OK | no non-owner users on production |
| Organisations / subscriptions | 0 / 0 | 0 / 0 (0 active) | OK | no EPC claims to conflict with |
| Reservation requests | 1 | 0 | Note | the preview one is from testing/expo; preview also has 1 `trial_shares` row with a phone number |
| **Rollback** | | | | |
| Git tag for the live commit | — | — | Unknown | live SHA unknown (see below) |
| Backups / PITR | Unknown | Unknown | Unknown | not visible via SQL; check the dashboard (below) |

### How to fill the Unknowns (you, or me with access)
- **Live commit:** `npm i -g vercel && vercel login && vercel ls solarcircle-preview`, then `vercel inspect <url>` shows the Git SHA. Or use Vercel dashboard → project → Deployments; the Production deployment card shows the commit.
- **Env names per environment:** `vercel env ls` (names only), or Dashboard → Settings → Environment Variables.
- **Console errors and mobile view:** open the site in Chrome DevTools (Console tab; device toolbar at 375 px), or let me drive Chrome via the browser extension.
- **Backups:** Supabase Dashboard → each project → Database → Backups. It shows daily backups (Pro plan) and whether PITR is enabled, and since when.

### Rollback point (steps only; nothing done)
1. When the live SHA is known: `git tag live-2026-12-11 <sha> && git push origin live-2026-12-11`.
2. Supabase: **preview** is what the live site uses, so snapshot preview first. Dashboard → Database → Backups → take or download the latest. Without PITR, a schema+data dump: `pg_dump --no-owner -Fc` against each project's connection string, to a local file outside the repo. Repeat for production.
3. Vercel: any earlier deployment can be promoted instantly (Deployments → ⋯ → Promote to Production / Instant Rollback).

### Demo risks, ranked
1. **The demo runs on preview, not production.** The data matches, but preview has no cron refresh, open signup, anon-readable `pincode_stats` with prices, and test rows (1 reservation, 1 expo trial with a phone number).
2. **Expo pricing and `/booth` are still live.** Today's removal (`8956a7b`) is committed locally, not pushed, and not deployed.
3. **Lead enumeration.** Anyone can type `/leads/<n>` and learn which ids are real and their pincode.
4. **247 Google-closed companies sit in the top grades.** If the buyer spots one in a sample it hurts credibility. Also 600026 Vadapalani is shown under Avadi.
5. **All Google data expires on 2026-12-28.** Fine for today, but anything you promise the buyer must not include it after that date.
6. **Soft 404s.** Bad pincode, lead or trial URLs return 200, which looks odd if someone checks network tools.
7. **Unknown "1 issue" dev badge** and unverified mobile layout (needs a browser look before the demo).
