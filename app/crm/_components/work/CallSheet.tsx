'use client';
import { useState } from 'react';
import ActionForm from '@/components/ActionForm';
import BrandIcon from '@/components/BrandIcon';
import { showToast } from '@/components/Toast';
import { CALL_OUTCOME, INTEREST } from '@/lib/crm-solar';
import { addDays, todayIST } from '@/lib/seats-pure';
import { waHref } from '@/lib/contact';
import { callForm } from '../../form-actions';
import { isDue } from '@/lib/work-leads-pure';
import type { ActLead, ActPhone } from './LeadActions';
import Sheet from './Sheet';

const AGAIN = [['', 'No follow-up'], ['1', 'Tomorrow'], ['3', 'In 3 days'], ['7', 'Next week'], ['date', 'Pick a date']] as const;
type Again = (typeof AGAIN)[number][0];
/** What people nearly always do next; shown as the selected choice, so it can be changed before saving. */
const usual = (outcome: string): Again => (['no_answer', 'switched_off', 'callback'].includes(outcome) ? '1' : '');
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function PhoneList({ phones, onCall }: { phones: ActPhone[]; onCall?: () => void }) {
  return (
    <ul className="phones" aria-label="Phone numbers">
      {phones.map((p) => (
        <li key={p.show}>
          <span><a href={p.href} onClick={onCall}>{p.show}</a><span className="note">{p.from}</span></span>
          {p.whatsapp && <a className="btn small" href={waHref(p.whatsapp, 'Hello')} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p.show}`}><BrandIcon name="message" size={16} />WhatsApp</a>}
        </li>))}
    </ul>
  );
}

/** One call, recorded in one step: result, interest, when to call again, notes. */
export default function CallSheet({ lead, phones, onClose, onSaved }: { lead: ActLead; phones: ActPhone[]; onClose: () => void; onSaved: () => void }) {
  const [outcome, setOutcome] = useState('');
  const [picked, setPicked] = useState<Again | null>(null);
  const [date, setDate] = useState('');
  const spoke = outcome === 'connected' || outcome === 'callback';
  const again = picked ?? usual(outcome);
  const today = todayIST();
  const on = again === 'date' ? date : again ? addDays(today, Number(again)) : '';
  return (
    <Sheet title="How did the call go?" sub={lead.name} onClose={onClose}>{(close) => (<>
      {phones.length > 0 && <PhoneList phones={phones} />}
      <ActionForm action={callForm} className="sheet-f" onOk={(message) => { showToast(message); onSaved(); close(); }}>
        {lead.leadId ? <input type="hidden" name="lead_id" value={lead.leadId} /> : <input type="hidden" name="facility_lead_id" value={lead.facilityId ?? ''} />}
        <input type="hidden" name="follow_up_on" value={on} />
        <fieldset><legend className="lbl">Result</legend><div className="picks">
          {Object.entries(CALL_OUTCOME).map(([k, label]) => <label key={k} className="pick"><input type="radio" name="outcome" value={k} required checked={outcome === k} onChange={() => setOutcome(k)} />{label}</label>)}
        </div></fieldset>
        {spoke && <fieldset><legend className="lbl">Are they interested?</legend><div className="picks">
          {Object.entries(INTEREST).map(([k, label]) => <label key={k} className="pick"><input type="radio" name="interest" value={k} defaultChecked={lead.interest === k} />{label}</label>)}
        </div></fieldset>}
        {outcome && <>
          <fieldset><legend className="lbl">Call again</legend><div className="picks">
            {AGAIN.map(([k, label]) => <label key={k} className="pick"><input type="radio" name="again" value={k} checked={again === k} onChange={() => setPicked(k)} />{label}</label>)}
          </div>
            {again === 'date' ? <input type="date" required min={today} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Call again on" />
              : on && <p className="note">{day(on)}</p>}
          </fieldset>
          <div className="field"><label htmlFor="call-note">Notes (optional)</label>
            <textarea id="call-note" name="note" maxLength={4000} rows={2} placeholder="Who you spoke to and what they said" /></div>
        </>}
        {isDue(lead) && <p className="note">Saving this also ticks off the follow-up that is due.</p>}
        <button className="btn primary big">Save call</button>
      </ActionForm></>)}
    </Sheet>
  );
}
