# EXPO_FAILURE_FALLBACKS — if it breaks on stage, do this

| Failure | Signal | Fallback (no debugging on stage) |
|---|---|---|
| Session expired | Pages show signed-out state, no seats | Keep a `/login` tab open beforehand; re-send link BEFORE doors. If dead on stage: continue anonymously (steps 1–9 work signed-out) and narrate "gated content unlocks after sign-in." |
| Map blank (no tiles) | Grey box, list still fine | Point at the new caption: "Map tiles need internet — every territory is in the list below." Do the whole demo from the list. |
| Slow internet | Skeletons linger | Skeletons (`Loading map…`, route loaders) hold the layout; talk over them, never refresh rapidly. |
| Empty search | "No territory matches" | Planned beat (step 4) — clear one filter live and continue. |
| Export fails/quota | Error JSON downloads or 429 | Open the PRELOADED CSV from the device; say "fresh pull runs the same query — I saved this morning's." |
| No satellite key | "Add a Maps Embed key" placeholder | Expected: click through to Google/Bing aerial links; never apologize twice. |
| Accidental pipeline Refresh | Nothing visibly happens | Say so: "refresh queues async work — results land later, nothing to watch." Move on. |
| Projector/mobile layout | Narrow viewport | Layouts collapse at 900/600px; the list, tables (stacked cards), and nav wrap — verified in code. If cramped, use the laptop screen, not the projector. |
| Wrong question (CRM/projects/WhatsApp) | "Can it do X?" | "Not in this release — discovery-to-seat is the product; CRM is an authored, unapplied migration." |

## Fallback screenshots (capture on the DEMO device after seeding)
This environment has no browser harness, so capture these six shots night-before and keep them in one folder: home hero + Explorer filtered; pincode aggregates; lead detail panels; locked-state on a non-subscribed pincode; `/account` seats; `/admin` overview. If the network dies mid-demo, present from the shots.
