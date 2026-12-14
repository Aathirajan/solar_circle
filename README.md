# SolarCircle

Verified C&I rooftop solar leads for Tamil Nadu, sold by pincode. Next.js 15 (App Router) on Supabase.

Live: **https://solar-circle.vercel.app** (the project URL; `lib/site.ts` uses it for every absolute link).

## What's in it

| Route | Who | What |
|---|---|---|
| `/` | everyone | Territory map of all 385 pincodes (MapLibre, sized by verified rooftop kWp, coloured by tier), a filterable list and a masked sample lead |
| `/p/[pincode]` | everyone | Pincode pack: metrics, map of every roof over 10,000 sq ft, reservation form. No lead rows |
| `/p/[pincode]` | subscribers, admins | Every verified lead in the pincode, all on the map |
| `/leads/[id]` | subscribers | Lead detail: satellite view of the roof, location map, MCA, Google listing check, Google Solar figures, satellite review, imagery records with dates |
| `/leads/[id]/proposal` | subscribers | Co-branded proposal for one lead, saved per workspace, printed to PDF |
| `/crm/*` | signed in | Saved companies, pipeline, contacts, follow-ups, activity, brand kit |
| `/login` | everyone | Email sign-in link (Supabase Auth) |
| `/account` | signed in | The company's seats, trials and payments |
| `/pay/[pincode]` | companies with a trial or seat there | UPI QR code and payment reference. An admin approves it in `/admin`. Needs `UPI_VPA` and `supabase/sql/20` |
| `/admin` | admins | Reservation requests, companies, linking people, granting/ending seats, revenue, pipeline runs, Google free-tier usage |

All data is read on the server with the Supabase secret key; the browser never gets it. Tables keep row level security on; only the account, CRM and proposal tables have policies, so a signed-in person can read their own workspace and nothing else.

## Setup

```bash
npm install
cp .env.example .env.local    # then fill SUPABASE_SECRET_KEY and ADMIN_EMAILS
npm run dev                   # http://localhost:3000
```

### Supabase settings (dashboard)
- **Authentication → URL Configuration**: set *Site URL* to `https://solar-circle.vercel.app` and add `https://solar-circle.vercel.app/auth/callback` (plus `http://localhost:3000/auth/callback` for local dev) to *Redirect URLs*.
- **Check this first if sign-in links open the wrong site**: when the callback is missing from *Redirect URLs*, Supabase ignores it and sends people to *Site URL*.
- Supabase's built-in mailer is for testing only and is heavily rate-limited; add your own SMTP under **Authentication → Emails** before inviting buyers.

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

Google Maps Platform content (listing name, address, location) may be kept 30 days; `google_checks_due` lists what needs refreshing.

## Deploy
Vercel works out of the box: import the repo, add the same environment variables (set `NEXT_PUBLIC_SITE_URL=https://solar-circle.vercel.app`), and add the production `/auth/callback` URL in Supabase.
