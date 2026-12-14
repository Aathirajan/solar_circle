/** Proposal maths, colours and input checks. No imports, unit-tested. */

/** Typical yearly AC output of a fixed rooftop system in Tamil Nadu. A planning assumption, editable per workspace and per proposal. */
export const DEFAULT_YIELD = 1450;
/** Yearly kWh for the system size we show. Not Google Solar's figure: that one is for the roof's largest possible layout. */
export const yearlyKwh = (kwp: number | null | undefined): number | null => (kwp && kwp > 0 ? Math.round(kwp * DEFAULT_YIELD) : null);
/** Yearly loss of panel output used in the 10-year view. */
export const DEGRADATION = 0.007;
/** India grid average, kg CO2 per kWh (CEA CO2 Baseline Database, FY 2023-24). */
export const GRID_KG_PER_KWH = 0.727;
export const YEARS = 10;

export type Numbers = { kwp: number | null; pricePerKwp: number | null; tariff: number | null; yieldKwh: number };
export type Results = {
  kwhYear: number | null; co2Tonnes: number | null; cost: number | null; savingsYear1: number | null; paybackYears: number | null;
  /** Net position at the end of year 0 to 10. */
  cumulative: number[] | null;
};

/** Only what the inputs support: without a price or a tariff there is no payback, rather than a guessed one. */
export function calculate(n: Numbers): Results {
  const kwhYear = n.kwp ? n.kwp * n.yieldKwh : null;
  const cost = n.kwp && n.pricePerKwp ? n.kwp * n.pricePerKwp : null;
  const savingsYear1 = kwhYear && n.tariff ? kwhYear * n.tariff : null;
  let paybackYears: number | null = null;
  let cumulative: number[] | null = null;
  if (cost && savingsYear1) {
    let net = -cost;
    cumulative = [net];
    for (let y = 1; y <= 40; y++) {
      const saved = savingsYear1 * (1 - DEGRADATION) ** (y - 1);
      if (paybackYears === null && net + saved >= 0) paybackYears = y - 1 + -net / saved;
      net += saved;
      if (y <= YEARS) cumulative.push(net);
    }
  }
  return { kwhYear, co2Tonnes: kwhYear ? (kwhYear * GRID_KG_PER_KWH) / 1000 : null, cost, savingsYear1, paybackYears, cumulative };
}

/** Starting system size: our own roof estimate only. Where planning_kwp was lowered to Google Solar's
 * maximum it stays blank, because Google Solar figures may not be reused in a document like this. */
export function startingKwp(l: { planning_kwp: number | null; roof_est_kwp: number | null }): number | null {
  const plan = Number(l.planning_kwp) || null;
  return plan && plan === Number(l.roof_est_kwp) ? plan : null;
}

/* ---------- colours ---------- */
export function parseHex(raw: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((raw || '').trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h);
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}
/** Readable text colour on any brand colour. */
export const inkOn = (bg: string): string => (contrast(bg, '#ffffff') >= contrast(bg, '#14201b') ? '#ffffff' : '#14201b');
/** The colour if it can be seen on `bg`, otherwise the readable ink. */
export const visibleOn = (color: string, bg: string, min = 3): string => (contrast(color, bg) >= min ? color : inkOn(bg));
/** Greys, near-whites and near-blacks are page furniture, not a brand colour. */
export function isBrandColor(hex: string): boolean {
  const c = rgb(hex);
  const max = Math.max(...c), min = Math.min(...c);
  return max - min >= 40 && max >= 50 && min <= 225;
}

/* ---------- logo ---------- */
export const MAX_LOGO_BYTES = 300_000;
/** Image type from the bytes themselves, never from a file name or a server's header. */
export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  const head = new TextDecoder().decode(b.slice(0, 1000)).trimStart();
  return /^(<\?xml|<!--|<!DOCTYPE svg|<svg[\s>])/i.test(head) && /<svg[\s>]/i.test(head) ? 'image/svg+xml' : null;
}
export function toLogo(b: Uint8Array): string | null {
  const type = b.length > 0 && b.length <= MAX_LOGO_BYTES ? sniffImage(b) : null;
  return type ? `data:${type};base64,${Buffer.from(b).toString('base64')}` : null;
}
/** Re-checks an uploaded data URI. Blank means "no logo"; anything else that is not a small image throws. */
export function parseLogo(raw: string): string | null {
  if (!raw) return null;
  const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  const logo = m && toLogo(new Uint8Array(Buffer.from(m[1], 'base64')));
  if (!logo) throw new Error('the logo must be a PNG, JPG, WebP or SVG under 300 KB');
  return logo;
}

/* ---------- forms ---------- */
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').trim().slice(0, max) || null;
const positive = (f: FormData, k: string, label: string, max: number): number | null => {
  const raw = text(f, k, 30)?.replace(/[,\s₹]/g, '');
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > max) throw new Error(`${label} must be between 0 and ${max.toLocaleString('en-IN')}`);
  return n;
};
const color = (f: FormData, k: string): string | null => {
  const raw = text(f, k, 10);
  if (!raw) return null;
  const hex = parseHex(raw);
  if (!hex) throw new Error('colours must look like #0A3B2A');
  return hex;
};
const rates = (f: FormData) => ({
  price_per_kwp: positive(f, 'price_per_kwp', 'price per kWp', 500_000),
  tariff: positive(f, 'tariff', 'tariff', 100),
  yield_kwh: positive(f, 'yield_kwh', 'yearly output per kWp', 2500),
});

export type BrandKit = {
  company_name: string | null; tagline: string | null; about: string | null; phone: string | null; email: string | null;
  website: string | null; address: string | null; logo: string | null; primary_color: string | null; accent_color: string | null;
  price_per_kwp: number | null; tariff: number | null; yield_kwh: number | null;
};
export function parseBrandKit(f: FormData): BrandKit {
  return {
    company_name: text(f, 'company_name', 200), tagline: text(f, 'tagline', 200), about: text(f, 'about', 900), phone: text(f, 'phone', 50),
    email: text(f, 'email', 254), website: text(f, 'website', 200), address: text(f, 'address', 400),
    logo: parseLogo(String(f.get('logo') ?? '')), primary_color: color(f, 'primary_color'), accent_color: color(f, 'accent_color'), ...rates(f),
  };
}

export type Proposal = {
  client_name: string | null; contact_name: string | null; client_website: string | null; client_logo: string | null; client_color: string | null;
  kwp: number | null; price_per_kwp: number | null; tariff: number | null; yield_kwh: number | null; valid_until: string | null; note: string | null;
};
export function parseProposal(f: FormData): Proposal {
  const until = text(f, 'valid_until', 10);
  if (until && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until)))) throw new Error('the valid-until date is not valid');
  return {
    client_name: text(f, 'client_name', 200), contact_name: text(f, 'contact_name', 200), client_website: text(f, 'client_website', 200),
    client_logo: parseLogo(String(f.get('client_logo') ?? '')), client_color: color(f, 'client_color'),
    kwp: positive(f, 'kwp', 'system size', 50_000), ...rates(f), valid_until: until, note: text(f, 'note', 900),
  };
}

/* ---------- roof outline ---------- */
/** SVG path of a lng/lat MultiPolygon, true to shape and north-up, fitted inside w x h. `metres` is the ground length of one unit. */
export function outlinePath(geo: { coordinates: [number, number][][][] }, w: number, h: number): { d: string; metres: number } | null {
  const pts = geo.coordinates.flat(2) as [number, number][];
  if (!pts.length) return null;
  const k = Math.cos((pts[0][1] * Math.PI) / 180);
  const xs = pts.map((p) => p[0] * k), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y1 = Math.max(...ys);
  const dx = Math.max(...xs) - x0, dy = y1 - Math.min(...ys);
  if (!(dx > 0) || !(dy > 0)) return null;
  const scale = Math.min(w / dx, h / dy);
  const ox = (w - dx * scale) / 2, oy = (h - dy * scale) / 2;
  const d = geo.coordinates.flat(1).map((ring) =>
    ring.slice(0, -1).map((p, i) => `${i ? 'L' : 'M'}${((p[0] * k - x0) * scale + ox).toFixed(1)} ${((y1 - p[1]) * scale + oy).toFixed(1)}`).join('') + 'Z').join('');
  return { d, metres: 111_320 / scale };
}

/* ---------- reading a brand from a web page ---------- */
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/&amp;/g, '&').trim();
};
const resolve = (href: string, base: string): URL | null => {
  try { const u = new URL(href, base); return href && /^https?:$/.test(u.protocol) ? u : null; } catch { return null; }
};
/** Likely logo addresses, best first. */
export function logoCandidates(html: string, base: string): string[] {
  const found: [number, string][] = [];
  const add = (score: number, href: string) => { const u = resolve(href, base); if (u) found.push([score, u.href]); };
  (html.match(/<img\b[^>]*>/gi) || []).forEach((t, i) => {
    const src = attr(t, 'data-src') || attr(t, 'src');
    const hint = `${src} ${attr(t, 'class')} ${attr(t, 'id')} ${attr(t, 'alt')}`;
    // Client, partner and certification strips are full of other companies' logos.
    if (/logo|brand/i.test(hint) && !/client|partner|customer|certif|\biso\b|payment/i.test(hint)) add(100 - Math.min(i, 50), src);
  });
  for (const t of html.match(/<link\b[^>]*>/gi) || []) {
    const rel = attr(t, 'rel').toLowerCase().split(/\s+/);
    if (rel.includes('apple-touch-icon')) add(40, attr(t, 'href'));
    else if (rel.includes('icon')) add(30, attr(t, 'href'));
  }
  return [...new Set(found.sort((a, b) => b[0] - a[0]).map((x) => x[1]))];
}
export function stylesheets(html: string, base: string): string[] {
  const host = new URL(base).host;
  return (html.match(/<link\b[^>]*>/gi) || []).filter((t) => /stylesheet/i.test(attr(t, 'rel')))
    .map((t) => resolve(attr(t, 'href'), base)).filter((u): u is URL => u?.host === host).map((u) => u.href);
}
/** Stock palettes that ship with Bootstrap and WordPress: on the page whether or not the company uses them. */
const STOCK = new Set(('#0d6efd #007bff #0b5ed7 #0a58ca #0069d9 #6610f2 #6f42c1 #d63384 #e83e8c #dc3545 #bb2d3b #fd7e14 #ffc107 #198754 #157347 #28a745 #20c997 #0dcaf0 #17a2b8 '
  + '#cf2e2e #ff6900 #fcb900 #7bdcb5 #00d084 #8ed1fc #0693e3 #eb144c #f78da7 #9900ef #9b51e0 #32373c').split(' '));
/** The declared theme colour, else the most used real colour in the page's styles. */
export function brandColor(html: string, css: string): string | null {
  const theme = (html.match(/<meta\b[^>]*>/gi) || []).filter((t) => attr(t, 'name').toLowerCase() === 'theme-color').map((t) => parseHex(attr(t, 'content')))[0];
  if (theme && isBrandColor(theme)) return theme;
  const count = new Map<string, number>();
  for (const m of `${html}\n${css}`.matchAll(/[:\s,](#[0-9a-f]{6}|#[0-9a-f]{3})(?=[\s;,}"'!)])/gi)) {
    const hex = parseHex(m[1]);
    if (hex && isBrandColor(hex) && !STOCK.has(hex)) count.set(hex, (count.get(hex) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
