'use client';
import Link from 'next/link';
import { inr, num } from '@/lib/format';
import { offerPrice } from '@/lib/offer';
import { areaTitle, areaTooltip, mwpText } from '@/lib/territory';
import type { PinRow } from '../Explorer';

const Chevron = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
);

/** One territory. The main area selects it (pans the map); the chevron opens the pincode; Reserve goes straight to the form.
 * TODO(owner): the expo plan is a shared seat (see ReserveForm: seat="shared"; a pincode is full at 3 shared seats),
 * so no "One EPC per pincode" badge or Taken/Available status is shown. Add them here if an exclusive plan is sold. */
export default function TerritoryRow({ r, showPrice, selected, onHover, onSelect }:
  { r: PinRow; showPrice: boolean; selected: boolean; onHover: (id: string | null) => void; onSelect: (id: string) => void }) {
  const title = areaTitle(r.post_offices, r.corporation);
  return (
    <li id={`t-${r.pincode}`} className={`trow${selected ? ' on' : ''}`} onMouseEnter={() => onHover(r.pincode)} onMouseLeave={() => onHover(null)}>
      <button type="button" className="trow-main" aria-pressed={selected} title={areaTooltip(r.post_offices, r.corporation)}
        onClick={() => onSelect(r.pincode)} onFocus={() => onHover(r.pincode)} onBlur={() => onHover(null)}>
        <span className="trow-t">{title}</span>
        <span className="trow-s">
          <span className="num">{r.pincode}</span>
          <span className={`tier t-${r.tier}`}>{r.tier}</span>
          {r.owned && <span className="tier t-own">Yours</span>}
        </span>
        <span className="trow-n">
          {showPrice && <span className="trow-p">{inr(offerPrice(r.tier))}<span className="per">/mo</span></span>}
          <span className="num">{num(r.va + r.vb)} leads · {mwpText(r.planning_kwp)}</span>
        </span>
      </button>
      <Link className="btn small trow-res" href={`/p/${r.pincode}#reserve`} aria-label={`Reserve ${r.pincode}`}>Reserve</Link>
      <Link className="trow-go" href={`/p/${r.pincode}`} aria-label={`Open ${r.pincode}, ${title}`}><Chevron /></Link>
    </li>
  );
}
