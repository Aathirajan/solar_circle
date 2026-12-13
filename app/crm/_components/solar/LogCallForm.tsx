'use client';
import { useState } from 'react';
import ActionForm from '@/components/ActionForm';
import { CALL_OUTCOME, INTEREST } from '@/lib/crm-solar';
import { callForm } from '../../form-actions';

/** One call in one step: result, interest, notes and when to call again. */
export default function LogCallForm({ orgId, leadId, interest }: { orgId: string; leadId: string; interest: string | null }) {
  const [outcome, setOutcome] = useState('');
  const spoke = outcome === 'connected' || outcome === 'callback';
  return (
    <ActionForm action={callForm} className="stack" clearOnOk onOk={() => setOutcome('')}>
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="lead_id" value={leadId} />
      <fieldset><legend className="lbl">How did the call go?</legend><div className="choices">
        {Object.entries(CALL_OUTCOME).map(([k, label]) => (
          <label key={k} className="choice"><input type="radio" name="outcome" value={k} required checked={outcome === k} onChange={() => setOutcome(k)} />{label}</label>))}
      </div></fieldset>
      {spoke && <>
        <label htmlFor="call-interest">Are they interested?</label>
        <select id="call-interest" name="interest" defaultValue={interest ?? ''}>
          <option value="">Did not ask yet</option>
          {Object.entries(INTEREST).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </>}
      <label htmlFor="call-note">Notes (optional)</label>
      <textarea id="call-note" name="note" maxLength={4000} rows={2} placeholder="Who you spoke to and what they said" />
      <label htmlFor="call-next">Call again on (optional)</label>
      <input id="call-next" name="follow_up_on" type="date" />
      <button className="btn primary">Save call</button>
    </ActionForm>
  );
}
