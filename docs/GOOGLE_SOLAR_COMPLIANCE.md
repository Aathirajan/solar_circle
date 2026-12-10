# Google Solar API data: retention and permitted-use audit (preview)

Audited 2026-12-09.
- **Read-only:** nothing was refreshed, deleted or overwritten, and no API calls were made.
- **Terms:** Google Maps Platform Service Specific Terms §21 (last modified 24 Nov 2026), read 2026-12-08.

## Rules that apply
- **21.2 Caching.** Building Insights and Data Layers may be cached for up to **30 consecutive calendar days**, then deleted.
  - Exception: data incorporated into fixed media (design, feasibility study, commercial proposal, marketing materials) for use in a Downstream Transaction.
- **21.1 Permitted use.** Only to:
  - (a) determine the feasibility of installing energy systems for an address or area
  - (b) design or install a system
  - (c) a Downstream Transaction: a design or proposal *requested by a user for a particular address*, or marketing materials where *a user has opted in*

## Deadline

| Rows | Acquired (`checked_on`) | Delete or refresh by | Days left (from 2026-12-09) |
|---|---|---|---|
| **1,343** (all) | 2026-11-28 | **2026-12-28** | 19 |

- **Scope:** 1,343 distinct roofs, linked to 1,714 leads, of which 1,451 are verified.
- **One cohort:** every row shares the same date. There is no early or late group, so the whole table reaches the deadline on the same day.
- **Tracking:** the view `public.roof_solar_retention` (migration 14) shows each row's `delete_or_refresh_by` and `overdue` flag.

## Copies of the data outside `solar_insights`

| Where | What | Note |
|---|---|---|
| `imagery_records` (1,343 rows, source "Google Solar API") | Imagery month and quality | Same 30-day clock |
| `lead_roofs.planning_kwp` | 10 values capped by Google's `max_kwp` (the other 1,704 are SolarCircle's own estimate) | The 10 capped values are derived from Solar data |
| `app_leads` view | Joins `solar_insights` | A view, not a copy |
| CSV export (`app/api/export/route.ts`) | `kwh_ac_year_est`, `solar_imagery` columns | **Exports Solar data into files outside our control.** Once downloaded they can't be deleted on day 30 |

## Where it is shown

| Surface | Audience | Concern |
|---|---|---|
| Public trial page `/t/[token]` (`lib/trial-public.ts`) | An EPC holding a share link; 1 active share (3 leads, all with Solar data, expires 2026-12-15) | **Flag for review.** Shows Google Solar max kWp, panels, area, kWh and imagery month to an installer about a business that has neither requested a proposal nor opted in. This may fall outside 21.1(c) |
| Booth follow-up preview (`/booth/followups/[id]`, `lib/booth-pure.ts`) | Platform admin | Same data, internal |
| Lead page, pincode page, `LeadBadges`, dashboard (`lib/data.ts`) | Signed-in members | Internal lead generation; 21.1(a) "feasibility for a geographic area" is the closest basis. Legal view needed |
| CSV export | Admin | See above |

## Downstream-transaction exception
- **No record can currently be shown to qualify.** The preview database has no proposal, quote or design records; `lead_verifications` and `organizations` are empty.
- **Trial shares and reservation requests don't qualify:** they are SolarCircle sharing leads with installers, not a proposal requested by the business owner.
- **To use the exception:**
  - record per lead that a business requested a proposal or opted in;
  - keep the Solar figures inside that fixed document (e.g. a PDF proposal), not in `solar_insights`.

## Actions (decisions are yours; none were taken)

| By | Action |
|---|---|
| Now | Decide whether the public trial card should keep showing Google Solar figures. Option: show only SolarCircle's own footprint-based estimate (`planning_kwp` from Open Buildings) on public pages |
| Now | Decide whether CSV export should drop `kwh_ac_year_est` and `solar_imagery` |
| **Before 2026-12-28** | Choose for the 1,343 rows: (a) refresh: about 1,343 Building Insights calls, inside the configured 10,000/month free cap (`api_caps`) if that matches the account's real free tier, and the 30-day clock restarts; or (b) delete the `solar_insights` rows, the Google rows in `imagery_records`, and the 10 Google-capped `planning_kwp` values |
| With legal advice | Confirm whether lead generation counts as 21.1(a) "feasibility for a geographic area" |
| Ongoing | Fix the pipeline worker so a refresh upserts instead of deleting and re-inserting `imagery_records`, and so deletion runs automatically at day 30 (use `roof_solar_retention.overdue`) |
