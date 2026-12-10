'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MapPoint } from './MapView';
import { inr, num, TIER_COLOR } from '@/lib/format';
import { offerPrice } from '@/lib/offer';
import { TIERS, areaTitle, mwpText, regionOf } from '@/lib/territory';
import TerritoryMap from './territory/TerritoryMap';
import TerritoryList from './territory/TerritoryList';

export type PinRow = { pincode: string; corporation: string; post_offices: string | null; lat: number | null; lng: number | null; tier: string | null;
  rank: number; va: number; vb: number; planning_kwp: number; prime_good_roofs: number; owned: boolean };

type SortKey = 'value' | 'kwp' | 'leads' | 'pincode';
/** List order only; the underlying ranking is unchanged. */
const SORTS: Record<SortKey, { label: string; cmp: (a: PinRow, b: PinRow) => number }> = {
  value: { label: 'Best opportunity', cmp: (a, b) => a.rank - b.rank },
  kwp: { label: 'Most capacity', cmp: (a, b) => b.planning_kwp - a.planning_kwp },
  leads: { label: 'Most leads', cmp: (a, b) => (b.va + b.vb) - (a.va + a.vb) },
  pincode: { label: 'Pincode', cmp: (a, b) => a.pincode.localeCompare(b.pincode) },
};
const MOBILE = '(max-width: 767px)';
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Territory explorer: filters, a sticky map and a page-scrolling list, linked both ways. */
export default function Explorer({ rows }: { rows: PinRow[] }) {
  const router = useRouter();
  const [tier, setTier] = useState(''); const [region, setRegion] = useState(''); const [q, setQ] = useState(''); const [sort, setSort] = useState<SortKey>('value');
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [scrollTo, setScrollTo] = useState<{ id: string; n: number } | null>(null);
  const [view, setView] = useState<'map' | 'list'>('list');

  const regions = useMemo(() => [...new Set(rows.map((r) => regionOf(r.corporation)))].sort(), [rows]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (!tier || r.tier === tier) && (!region || regionOf(r.corporation) === region) &&
      (!s || r.pincode.includes(s) || r.corporation.toLowerCase().includes(s) || (r.post_offices || '').toLowerCase().includes(s)))
      .sort(SORTS[sort].cmp);
  }, [rows, tier, region, q, sort]);
  const maxK = Math.max(1, ...rows.map((r) => r.planning_kwp));
  const points: MapPoint[] = useMemo(() => list.filter((r) => r.lat && r.lng).map((r) => ({
    id: r.pincode, lat: r.lat!, lng: r.lng!, color: TIER_COLOR[r.tier || 'Bronze'] || TIER_COLOR.Bronze, radius: 4 + Math.sqrt(r.planning_kwp / maxK) * 18,
    label: `${areaTitle(r.post_offices, r.corporation)} · ${r.pincode}`,
    sub: `${r.tier} · ${inr(offerPrice(r.tier))}/month · ${num(r.va + r.vb)} leads · ${mwpText(r.planning_kwp)}`,
    href: `/p/${r.pincode}`, ring: r.owned })), [list, maxK]);
  const filtered = !!(q || region || tier);
  const clear = () => { setQ(''); setRegion(''); setTier(''); };

  // Map circle → select and bring its row into view (switching to the list on phones).
  const pickFromMap = useCallback((id: string) => {
    setSelectedId(id);
    if (window.matchMedia(MOBILE).matches) setView('list');
    setScrollTo((s) => ({ id, n: (s?.n ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (!scrollTo) return;
    document.getElementById(`t-${scrollTo.id}`)?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
  }, [scrollTo]);
  // List row → select and pan the map. On a phone in list view the map is hidden, so open the pincode instead.
  const pickFromList = (id: string) => {
    if (window.matchMedia(MOBILE).matches && view === 'list') { router.push(`/p/${id}`); return; }
    setSelectedId(id); setFocus(null); requestAnimationFrame(() => setFocus(id));
  };

  return (
    <div className={`board view-${view}`}>
      <div className="filters" role="search" aria-label="Filter territories">
        <input type="search" aria-label="Search pincode or area" placeholder="Pincode or area" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}><option value="">All regions</option>{regions.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Sort territories" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>{(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>Sort: {SORTS[k].label}</option>)}</select>
        <div className="chips" role="group" aria-label="Tier">{['', ...TIERS].map((t) => <button key={t || 'all'} type="button" className="chip" aria-pressed={tier === t} onClick={() => setTier(t)}>
          {t && <i className="dot" style={{ background: TIER_COLOR[t] }} />}{t || 'All tiers'}</button>)}</div>
      </div>
      <div className="viewtoggle" role="group" aria-label="Show">
        <button type="button" className="chip" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
        <button type="button" className="chip" aria-pressed={view === 'map'} onClick={() => setView('map')}>Map</button>
      </div>
      <TerritoryMap points={points} highlightId={hoverId ?? selectedId} focusId={focus} onPick={pickFromMap} />
      <TerritoryList list={list} total={rows.length} tier={tier} filtered={filtered} selectedId={selectedId}
        onHover={setHoverId} onSelect={pickFromList} onClear={clear} />
    </div>
  );
}
