'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import type { MapPoint } from './MapView';
import { inr, mwp, num, TIER_COLOR } from '@/lib/format';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map map-loading" style={{ height: 560 }} /> });

export type PinRow = { pincode: string; corporation: string; post_offices: string | null; lat: number | null; lng: number | null; tier: string | null;
  price_exclusive: number | null; price_shared: number | null; va: number; vb: number; planning_kwp: number; prime_good_roofs: number; owned: boolean };

const TIERS = ['Platinum', 'Gold', 'Silver', 'Bronze'];

export default function Explorer({ rows }: { rows: PinRow[] }) {
  const [tier, setTier] = useState(''); const [city, setCity] = useState(''); const [q, setQ] = useState('');
  const cities = useMemo(() => [...new Set(rows.map((r) => r.corporation))].sort(), [rows]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (!tier || r.tier === tier) && (!city || r.corporation === city) &&
      (!s || r.pincode.includes(s) || r.corporation.toLowerCase().includes(s) || (r.post_offices || '').toLowerCase().includes(s)));
  }, [rows, tier, city, q]);
  const maxK = Math.max(1, ...rows.map((r) => r.planning_kwp));
  const points: MapPoint[] = useMemo(() => list.filter((r) => r.lat && r.lng).map((r) => ({
    id: r.pincode, lat: r.lat!, lng: r.lng!, color: TIER_COLOR[r.tier || 'Bronze'] || '#c4c9d4', radius: 4 + Math.sqrt(r.planning_kwp / maxK) * 18,
    label: `${r.pincode} · ${r.corporation}`, sub: `${r.tier} · ${inr(r.price_exclusive)}/mo · ${num(r.va + r.vb)} leads · ${mwp(r.planning_kwp)} MWp`,
    href: `/p/${r.pincode}`, ring: r.owned })), [list, maxK]);
  const total = list.reduce((a, r) => a + (r.price_exclusive || 0), 0);
  return (
    <div className="board">
      <div>
        <MapView points={points} navigate height={560} maxZoom={9} />
        <div className="legend">{TIERS.map((t) => <span key={t}><i className="dot" style={{ background: TIER_COLOR[t] }} />{t}</span>)}<span>size = verified rooftop kWp</span><span><i className="dot ring" />your territories</span></div>
      </div>
      <div className="list">
        <div className="filters">
          <select aria-label="City" value={city} onChange={(e) => setCity(e.target.value)}><option value="">All 25 corporations</option>{cities.map((c) => <option key={c}>{c}</option>)}</select>
          <input type="search" aria-label="Search" placeholder="Pincode or area" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips">{['', ...TIERS].map((t) => <button key={t || 'all'} className="chip" aria-pressed={tier === t} onClick={() => setTier(t)}>{t || 'All'}</button>)}</div>
        </div>
        <p className="count">{list.length} territories · {inr(total)}/month if each sold exclusive{city ? ` · city bundle ${inr(total * 0.8)}/month` : ''}</p>
        <div className="rows">
          {list.map((r) => (
            <Link key={r.pincode} href={`/p/${r.pincode}`} className="row">
              <span className="pin">{r.pincode}</span>
              <span><span className="strong">{r.corporation} <span className={`tier t-${r.tier}`}>{r.tier}</span>{r.owned && <span className="tier t-own">Yours</span>}</span><span className="sub">{r.post_offices}</span></span>
              <span className="price">{inr(r.price_exclusive)}<span className="sub">{num(r.va + r.vb)} leads · {mwp(r.planning_kwp)} MWp</span></span>
            </Link>))}
          {!list.length && <p className="count">No territory matches. Clear a filter.</p>}
        </div>
      </div>
    </div>
  );
}
