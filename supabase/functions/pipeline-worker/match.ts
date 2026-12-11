// Name matching shared by the Google and Apollo steps. Pure: no imports.
// ---------- name matching, ported from v4_score.py ----------
export const SUF = /\b(M S|PRIVATE|PVT|LIMITED|LTD|LLP|OPC|P|THE|AND|INDIA|CO|COMPANY|INDIAN|UNIT|I|II|III)\b/g;
const GENW = new Set(('INDUSTRIES INDUSTRY ENTERPRISES ENTERPRISE TEXTILES TEXTILE MILLS MILL ENGINEERING WORKS RUBBER PLASTICS PLASTIC STEELS STEEL FOODS FOOD ' +
  'PRODUCTS PRODUCT EXPORTS EXPORT IMPORTS TRADERS TRADING PRINTERS PRINTS PACKAGING PACKS FABRICS FASHIONS FASHION GARMENTS KNIT KNITS HOSIERY CHEMICALS ' +
  'CHEMICAL MOTORS AUTO AGRO SPINNING SOLUTIONS TECHNOLOGIES TECHNOLOGY SYSTEMS GROUP GLOBAL INTERNATIONAL TECH POLYMERS METALS METAL FORGINGS CASTINGS ' +
  'TOOLS ELECTRICALS ELECTRONICS PHARMA SRI SREE SHRI NEW').split(' '));
export const cl = (n: string) => (n || '').toUpperCase().replace(/^M\s*\/\s*S\.?/, '').split(' - ')[0].replace(/[^A-Z0-9 ]/g, ' ').replace(SUF, ' ');
export function seqRatio(a: string, b: string): number { // Python difflib.SequenceMatcher(None, a, b).ratio()
  if (!a.length && !b.length) return 1;
  const blocks = (alo: number, ahi: number, blo: number, bhi: number): number => {
    let besti = alo, bestj = blo, bestk = 0; let j2len = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (let j = blo; j < bhi; j++) if (a[i] === b[j]) {
        const k = (j2len.get(j - 1) || 0) + 1; next.set(j, k);
        if (k > bestk) { besti = i - k + 1; bestj = j - k + 1; bestk = k; }
      }
      j2len = next;
    }
    if (!bestk) return 0;
    return bestk + blocks(alo, besti, blo, bestj) + blocks(besti + bestk, ahi, bestj + bestk, bhi);
  };
  return (2 * blocks(0, a.length, 0, b.length)) / (a.length + b.length);
}
export function brandOk(a: string, b: string) {
  const ta = cl(a).split(/\s+/).filter((t) => t.length > 1 && !GENW.has(t)), tb = cl(b).split(/\s+/).filter((t) => t.length > 1 && !GENW.has(t));
  if (!ta.length || !tb.length) return cl(a).replace(/\s/g, '') === cl(b).replace(/\s/g, '');
  const ja = ta.join(''), jb = tb.join('');
  return seqRatio(ja, jb) >= 0.8 || ja.includes(jb) || jb.includes(ja);
}
export function sim(a: string, b: string) {
  if (!brandOk(a, b)) return 0.3;
  const ca = cl(a), cb = cl(b);
  const sa = new Set(ca.split(/\s+/).filter(Boolean)), sb = new Set(cb.split(/\s+/).filter(Boolean));
  const inter = [...sa].filter((x) => sb.has(x)).length, uni = new Set([...sa, ...sb]).size || 1;
  return Math.max(inter / uni, seqRatio(ca.replace(/\s/g, ''), cb.replace(/\s/g, '')));
}
export const km = (la1: number, lo1: number, la2: number, lo2: number) =>
  6371 * Math.hypot((la2 - la1) * Math.PI / 180, (lo2 - lo1) * Math.PI / 180 * Math.cos(la1 * Math.PI / 180));
