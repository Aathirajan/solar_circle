'use client';
import { useState } from 'react';
import { num } from '@/lib/format';
import type { PinRow } from '../Explorer';
import TerritoryRow from './TerritoryRow';

const FIRST = 12;

export default function TerritoryList({ list, total, tier, filtered, selectedId, onHover, onSelect, onClear }:
  { list: PinRow[]; total: number; tier: string; filtered: boolean; selectedId: string | null;
    onHover: (id: string | null) => void; onSelect: (id: string) => void; onClear: () => void }) {
  // A short list first: the rest of the page (sample lead, questions, contact) sits below it.
  const [all, setAll] = useState(false);
  const picked = list.findIndex((r) => r.pincode === selectedId);
  const shown = all ? list : list.filter((_, i) => i < FIRST || i === picked);
  return (
    <div className="tlist">
      <p className="tlist-h" aria-live="polite">
        <span>{filtered ? `${num(list.length)} of ${num(total)} territories` : `${num(total)} territories`}</span>
      </p>
      {list.length ? (<>
        <ul className="trows">
          {shown.map((r) => <TerritoryRow key={r.pincode} r={r} selected={selectedId === r.pincode} onHover={onHover} onSelect={onSelect} />)}
        </ul>
        {list.length > FIRST && <p className="tmore"><button type="button" className="btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${num(list.length)}`}</button></p>}
      </>) : (
        <div className="tempty">
          <p>No territory matches these filters.</p>
          <button type="button" className="btn" onClick={onClear}>Clear filters</button>
        </div>
      )}
    </div>
  );
}
