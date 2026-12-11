# EXPO_DEMO_GUIDE — 13-step live script (~12 minutes)

Device: dedicated demo laptop, preview deployment, demo mailbox pre-authed (see [EXPO_DEMO_DATA.md](EXPO_DEMO_DATA.md)). No OTP on stage, no pipeline refreshes, no production data. Illustrative vs verified labels are spoken at steps 6–8.

1. Open `/` — hero: "Tamil Nadu rooftop solar territories, verified roof by roof." Read the four figures (leads, MWp, territories, closed removed).
2. Platform intro (30s): one global intelligence corpus; EPCs subscribe per pincode; everything gated by seats.
3. Explorer: scroll the territory list — every row is a link; the map is a bonus, the list is the product.
4. Filters: set City to the showcase corporation, tap a tier chip, type the showcase pincode in Search. Clear the search to an empty result once ("No territory matches") and clear it — shows the empty state.
5. Open the showcase pincode (`/p/<PINCODE>`): prices (exclusive/shared), availability line.
6. Aggregates: read 3 metrics (verified leads, MWp planning capacity, roofs ≥10,000 sq ft). Say: "Planning estimates from our pipeline and Google Solar — ILLUSTRATIVE until phone-checked."
7. Facility intelligence: scroll the leads table (grade, roof sq ft, kWp, kWh/yr, checks badges); open one lead (`/leads/<id>`): company/MCA panel, roof panel, Google Solar panel, verify-links. Say: "Grey roofs are public Open Buildings data; coloured points are our matched leads."
8. Lead verification: show the "record what the map shows" form (do NOT submit on stage — or submit once as the single live write, then show it in the list).
9. Access model: scroll to the locked-state copy on a NON-subscribed pincode (open in a second tab beforehand) — "Leads are subscriber-only."
10. Account dashboard (`/account`): seats table, reservation requests, team list.
11. Seat management: point at the active demo seat; show a reservation request row and its status.
12. CSV export: click "Download leads (CSV)" on the showcase pincode (authorized seeded subscriber). If it hesitates, open the PRELOADED file (see fallbacks) without breaking flow.
13. Admin overview (optional, only if asked): `/admin` triage + pipeline panel; explicitly do NOT press Refresh — "refresh is async and invisible, wrong for stage."

Close: "Anonymous discovery, gated product, audited access — the list works with or without the map."
