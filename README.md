# SolarCircle

Verified C&I rooftop solar leads for Tamil Nadu, sold by pincode. Next.js 15 (App Router) on Supabase.

Live: **https://solar-circle.vercel.app** (the project URL; `lib/site.ts` uses it for every absolute link).

## What's in it

| Route | Who | What |
|---|---|---|
| `/` | everyone | Territory map of all 385 pincodes (MapLibre, sized by verified rooftop kWp, coloured by tier) and a filterable list with city-bundle pricing |
| `/p/[pincode]` | everyone | Pincode pack: prices, metrics, map of every roof over 10,000 sq ft plus lead roofs, lead table (three preview leads, the rest locked), reservation form |
| `/p/[pincode]` | subscribers, admins | Every verified lead in the pincode, all on the map, CSV download |
| `/leads/[id]` | preview leads, subscribers | Lead detail: satellite view of the roof, location map, MCA, Google listing check, Google Solar figures, satellite review, imagery records with dates |
| `/login` | everyone | Email sign-in link (Supabase Auth) |
| `/account` | signed in | The company's seats and CSV downloads |
| `/admin` | admins | Reservation requests, companies, linking people, granting/ending seats, revenue, pipeline runs, Google free-tier usage |

All data is read on the server with the Supabase secret key; the browser never gets it. Tables keep row level security on with no policies, so the publishable key can only be used for sign-in.

## Setup

```bash
npm install
cp .env.example .env.local    # then fill SUPABASE_SECRET_KEY and ADMIN_EMAILS
npm run dev                   # http://localhost:3000
```

### Supabase settings (dashboard)
- **Authentication → URL Configuration**: set *Site URL* to `https://solar-circle.vercel.app` and add `https://solar-circle.vercel.app/auth/callback` (plus `http://localhost:3000/auth/callback` for local dev) to *Redirect URLs*.
- Emails sent by Supabase's built-in mailer are rate-limited; add your own SMTP under **Authentication → Emails** before inviting buyers.

### Satellite view on lead pages
Create a separate Google key with only **Maps Embed API** enabled (free, no usage cap) and restrict it to your site's domain (HTTP referrers). Put it in `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY`. Without it, lead pages show Google Maps / Bing links instead.

### Base map
`NEXT_PUBLIC_MAP_STYLE` defaults to OpenFreeMap (free, no key, attribution shown). Any MapLibre style URL works (MapTiler, Stadia, etc.).

## First admin
Put your email in `ADMIN_EMAILS`, sign in once, then use `/admin` to add a company, link a buyer's email (they get an invite) and grant pincode seats. The database refuses a second exclusive seat on a pincode; shared seats stop at three and are blocked while an exclusive seat is active.

## Pipeline
Runs inside Supabase: queue a pincode from Admin → Pipeline or the "Refresh this pincode" button; a pg_cron job wakes the `pipeline-worker` Edge Function every minute while jobs wait, and due pincodes are queued nightly within the Google free tier. See `supabase/README.md`.

## Data
Main objects:

- `pincode_stats` (materialized): per-pincode counts, kWp, energy, imagery range, prices
- `app_leads` (view): one row per sellable VA/VB lead with MCA, estate, Google check, roof, Solar API and satellite review
- `imagery_records`: which imagery stands behind each roof, its date and a view link
- `organizations`, `members`, `subscriptions`, `reservation_requests`: the app's own tables

Google Maps Platform content (listing name, address, location) may be kept 30 days; `google_checks_due` lists what needs refreshing. The CSV export leaves Google listing fields out for that reason.

## Deploy
Vercel works out of the box: import the repo, add the same environment variables (set `NEXT_PUBLIC_SITE_URL=https://solar-circle.vercel.app`), and add the production `/auth/callback` URL in Supabase.
