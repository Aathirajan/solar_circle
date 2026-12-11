# SolarCircle brand kit

Taken from the SolarCircle visiting card. It has everything you need to give the website the same look.

## Colours
| Role | Hex | Use |
|---|---|---|
| Brand green | `#0A3B2A` | Header, hero, footer, dark sections, body text on light |
| Lime accent | `#B8E62E` | Highlights on green, primary buttons (green text on lime), the logo rays |
| Lime (light bg) | `#8DBA12` | Decorative only on white: rules, ray marks. **Not for text** (too low contrast) |
| Lime tint | `#EAF6C8` | Icon tiles, soft badges |
| Mist | `#F4F8F5` | Alternate light sections |
| Line | `#DCE7DF` | Borders, dividers |
| Muted text | `#3D5A4C` | Secondary text on white |
| Muted on dark | `#D3E4DA` | Secondary text on green |

Rule of thumb: about 60% white or mist, 30% brand green and 10% lime. Lime is the spark, so don't use it as a large background.

## Type
- **Montserrat** 700/800: headings and the wordmark. Letter-spacing −0.02em.
- **Inter** 400/500/600: body text, UI and buttons.
- Signature headline pattern: white heading on green, with the key phrase in lime, for example *Project intelligence for **solar EPCs***.

## Signature elements
- Lime rays mark (12 rays around an empty centre)
- Short lime rule (40×3px) under headings
- A photo cut on a diagonal with a thin 2px lime line along the edge (the card front)
- Lime-tint rounded tiles holding green line icons (the card back)

## Files
- `logo/` holds the full logo on dark, on light, and in single-colour green and white (SVG and 4x PNG), plus the mark on its own. The wordmark is outlined, so it needs no font.
- `favicon/` holds `favicon.svg`, `.ico`, 16/32 PNG, `apple-touch-icon.png`, 192/512 icons and `site.webmanifest`.
- `icons/` holds the line icons, which use `currentColor`, so set `color` to recolour them.
- `images/` holds the QR code for https://solar-circle.vercel.app (`qr-solar-circle.svg` / `.png`) and the rooftop photo crop. The photo is low-resolution, so use it only for small mockups and get a full-size photo for the hero.
- `tokens/` holds `tokens.css` (CSS variables plus ready-made button and accent classes), `tailwind.preset.js` and `tokens.json`.

## Drop-in `<head>`
```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#0A3B2A">
<link rel="stylesheet" href="/tokens.css">
```

## Logo use
- Keep clear space around the logo equal to the height of the mark.
- Minimum width: 120px for the full logo. Below that, use the mark on its own.
- On green, use the white wordmark with lime rays. On white, use the green wordmark with `#8DBA12` rays.
- Don't stretch the logo, recolour the rays to anything other than lime, white or green, or place it on the photo without a dark overlay.
