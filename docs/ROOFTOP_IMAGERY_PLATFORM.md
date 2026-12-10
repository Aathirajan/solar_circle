# Rooftop imagery and intelligence platform: design and status

Status on 2026-12-08:
- **Local code and tests:** implemented.
- **Migration 14:** written, NOT applied.
- **Imagery:** nothing downloaded.
- **Paid APIs:** none called.

Preview project only (`sdqviulivyswrasldkgs`). Production is never touched.

## 1. Inventory: what exists today (preview, read-only audit)

| Item | Rows | What it holds | Kind |
|---|---|---|---|
| `msme_leads`, verified (VA/VB) | 8,312 of 478,497 | Business records | Sourced |
| `roofs` | 67,370 | Open Buildings v3 building: **centroid point only** (`geometry(Point)`), `area_m2`/`area_sqft`, `confidence`, `plus_code` (all well formed; 1 code shared by 2 roofs), `est_kwp` | Area and confidence measured by Google's model; `est_kwp` is SolarCircle's calculation |
| `lead_roofs` | 5,431 (4,505 verified leads → 3,628 distinct roofs) | **One** primary roof per lead (PK `lead_id`), `how_matched` (nearest within 60 m / largest within 110 m), `distance_m`, `shared_by` (621 verified roofs are shared) | Inferred match |
| `solar_insights` | 1,343 (1,176 roofs of verified leads) | Google Solar `buildingInsights`: area, panels × 400 W, DC kWh, AC (×0.85), sunshine, segments, imagery month 2021-12 to 2025-10, all BASE quality. **All checked 2026-11-28** | Provider estimate (AC is SolarCircle's calculation) |
| `visual_reviews` | 65 | SolarCircle grade from Bing aerial review | Human judgement |
| `imagery_records` | 2,751 | **Dates only, no files**: 1,343 Google Solar months, 1,343 "Open Buildings 2023 or earlier", 65 Bing review links (`view_url`) | Reference |
| `api_usage` / `api_caps` + `sc_charge()` | 0 usage rows; caps `solar_building_insights` = 10,000/month, `places_text_search_pro` = 5,000 | Monthly free-tier guard | — |
| Storage buckets / objects | 0 / 0 | — | — |
| `pipeline-worker` edge function | — | `solar` stage calls `buildingInsights:findClosest`. **Deletes and re-inserts** `imagery_records` rows, so it keeps no history | — |

**Missing:**
- footprint polygons
- any stored image file
- capture resolution and size
- detection provenance beyond Open Buildings confidence
- more than one roof per lead
- a retry/failure queue for roofs
- per-record licence and retention

**Access:** all existing roof tables have RLS on with no policies, so anon and authenticated users are blocked. The service role reads them.

## 2. Schema (migration `supabase/sql/14_rooftop_imagery.sql`, additive)

Existing tables are reused unchanged. New entities map to your logical names:

| Logical entity | Implementation |
|---|---|
| rooftop_source_records | `roof_sources`: provider, dataset, version, licence and URL, attribution, retention (`permanent` / `cache_30d` / `reference_only`), `may_store_files`, `public_display`, `terms_checked_on`. Seeded with 6 sources |
| rooftop_geometry | `roof_footprints`: MultiPolygon 4326, `area_m2`, confidence, plus code, `source_version` (never downgraded), validity check |
| rooftop_imagery + captures | `roof_images`: one row per capture, many per roof, history kept. Carries `storage_path` (content-addressed), content type, bytes, sha256 (unique per roof), width/height, GSD, centre/bounds, `captured_on` + precision, `acquired_on`, `uploaded_at`, quality, status, licence note, `public_ok`, `retain_until`. A trigger refuses files from sources that may not store them, and caps cached sources at 30 days. View `roof_image_current` picks newest, then quality, then resolution, so older images never displace newer ones. View `roof_imagery_timeline` merges legacy `imagery_records` with stored files |
| rooftop_detections | `roof_detections`: kind, result JSON, confidence, method (model / human_review / provider), `model@version`, image link. Existing Open Buildings confidence stays in `roofs` and isn't copied |
| rooftop_solar_intelligence | Existing `solar_insights`, unchanged. View `roof_solar_retention` shows the 30-day delete-or-refresh date |
| Lead↔roof associations | `lead_roofs` stays the primary match. `lead_roof_links` adds extra or candidate roofs. View `lead_roof_all` combines both, with `shared_by` |
| Ingestion | `roof_ingest_tasks` (unique roof + source + kind, attempts, backoff, lease, `last_error` ≤ 500 chars, `cost_units`) and `sc_claim_roof_tasks()` (`FOR UPDATE SKIP LOCKED`; expired leases are reclaimed) |

**Security:**
- RLS is on for all new tables, with no policies.
- `revoke all` from anon and authenticated on tables, views and functions.
- No grants are added.

## 3. Storage architecture

- **Bucket:** `roof-imagery`, private, 20 MB limit, JPEG/PNG/WebP/TIFF only, no `storage.objects` policies, so only the service role can access it.
- **Path:** `ab/<sha256>.<ext>`. It contains no roof ID, lead ID or name. Identical bytes are stored once and recorded per roof.
- **Delivery:** server-side `createSignedUrl` (600 s), only when `public_ok` (owner consent) and the image is still stored. Trial pages read none of these tables today (enforced by a test).

## 4. Source and licensing matrix (terms read 2026-12-08)

| Source | Storable? | Basis | Plan |
|---|---|---|---|
| Google Maps Embed API | **No.** Live iframe only | Maps Platform ToS 3.2.3(a) no scraping/storing, (b) no caching | Display only, with "Imagery © Google" (already built) |
| Google Maps Static API | **No.** May be shown live, not stored or rehosted | Same, 3.2.3(a)/(b) | Not used. Paid beyond free tier |
| Google Map Tiles / Aerial View | **No** (Aerial View video ID only may be cached) | ToS 3.2.3; Service Terms §3 | Not used |
| Google Solar API `buildingInsights` / `dataLayers` (incl. the RGB GeoTIFF) | **Temporarily:** up to 30 consecutive days, then delete. Exception: data built into a fixed-media proposal for a Downstream Transaction | Service Specific Terms 21.2. **21.1 limits permitted use** to feasibility, design/install, or proposals/marketing requested by or opted into by a user | Keep as a 30-day cache. **Legal review needed (see below)** |
| Google Open Buildings v3 | **Yes, permanently.** Polygons, confidence, plus code; no imagery files exist | CC BY 4.0 or ODbL 1.0 | Import polygons (free download). Attribution: "Google Open Buildings v3, CC BY 4.0" |
| Bing Maps aerial | **No.** Free/basic accounts retired 30 Jun 2025; enterprise until 30 Jun 2028 | Microsoft notices | Keep the 65 existing links as references only |
| Sentinel-2 / Copernicus | Yes: free, full and open, attribution "Contains modified Copernicus Sentinel data [year]" | Copernicus legal notice | **Not useful:** 10 m pixels, so a 50 × 50 m roof is about 5 × 5 pixels |
| SolarCircle / EPC site or drone photos (owner's permission) | **Yes.** The only image source cleared for storage today | Own copyright + owner consent | Enabled in code (`solarcircle_site_photo`) |
| Commercial aerial (e.g. Maxar, Planet, Nearmap) or Indian government imagery (NRSC/Bhuvan) | Unknown: licence-specific and paid | Not reviewed | Needs a quote and a licence review before any use |

## 5. Cost estimates
These are free-tier calculations. Per-call prices above the caps were not re-verified today, except Static Maps ($2.00 per 1,000 after 10,000/month, checked earlier today).

| Item | Volume | Cost |
|---|---|---|
| Open Buildings polygons for 3,628 verified-lead roofs | A few public tile CSVs | **$0** (download bandwidth only) |
| Solar API for the 2,452 verified-lead roofs without data | One run | Inside the configured 10,000/month free cap, so **$0** if that cap matches the account's real free tier |
| Solar API 30-day refresh of 3,628 roofs | 3,628 per month | Inside 10,000 cap. Alternative: delete instead of refreshing |
| Static Maps | Each page view is a call | Not planned |
| Supabase Storage for site photos | ~0.5 MB × 3,628 ≈ 1.8 GB if every roof got one | Exceeds a 1 GB Free-plan limit; fits a Pro plan's included storage (plan limits not re-verified today) |

## 6. Ingestion architecture (`lib/imagery/`)

- **`sources.ts`:** code mirror of `roof_sources`; `canStoreFiles`, `retainUntil`.
- **`ingest.ts`:**
  - `ingestImage`: refuses non-storable sources before any upload; detects type from bytes; reads dimensions; sha256; duplicate check; content-addressed upload re-used on retry; unknown capture dates stay unknown.
  - `runTasks`: batches, per-task isolation, exponential backoff 5 min → 24 h up to `max_attempts`; time and task budgets; resume via leases; free-tier cap through `sc_charge` (on cap, claimed tasks return to the queue without spending an attempt).
  - `enqueue`: idempotent.
  - `safeError`: removes keys and tokens.
  - `publicImageUrl`: consent-gated signed URL.
- **`open-buildings.ts`:**
  - CSV/WKT parsing with strict validation.
  - Plus-code matching to existing roofs; ambiguous codes are skipped, not guessed.
  - Never downgrades a footprint version.
  - Creates no new roofs.
- **`supabase-store.ts`:** service-role implementation (server-only).
- **Multiple roofs per business:** `lead_roof_links` plus the `lead_roof_all` view. Tasks are keyed by roof, so a shared building is processed once.

**Recommended follow-up, not changed:** the existing `pipeline-worker` solar stage deletes and re-inserts `imagery_records`. It should instead upsert, and set the 30-day retention.

## 7. Rollback
- Run `supabase/sql/14_rollback.sql`. It drops only the objects 14 created and removes the bucket only if empty (remove files via the Storage API first).
- Before and after applying, check with `supabase/verify/14_verify_rooftop_imagery.sql`: the "existing:" counts must match.

## Decisions needed
1. Approve applying migration 14 to **preview**.
2. Approve the Open Buildings polygon import: free, about 3,628 roofs, from the public CSV tiles.
3. **Google Solar retention:** the 1,343 cached rows reach the 30-day limit on **2026-12-28**. Choose: refresh (inside the free cap), delete, or confirm they are in fixed-media proposals.
4. **Legal check on Solar API 21.1:** showing Solar estimates to EPCs about businesses that haven't asked for them may fall outside "permitted use". This affects the live trial cards too.
5. Whether to collect SolarCircle site/drone photos with owner consent. This is the only storable rooftop imagery path today.
