'use client';
import { useState } from 'react';
import ActionForm from '@/components/ActionForm';
import { showToast } from '@/components/Toast';
import { CRM_STAGE_LABEL, statusNeeds, type CrmStage } from '@/lib/crm-stages';
import { todayIST } from '@/lib/seats-pure';
import { statusForm } from '../../form-actions';
import type { ActLead, ActPhone } from './LeadActions';
import Sheet from './Sheet';

const REASONS = ['Price too high', 'Chose another installer', 'Not interested', 'Has solar already', 'Roof not suitable'];

/** Change status, and fill in only what that status still needs. */
export default function StatusSheet({ lead, phones, choices, onClose, onSaved }: { lead: ActLead; phones: ActPhone[]; choices: CrmStage[]; onClose: () => void; onSaved: () => void }) {
  const [stage, setStage] = useState<CrmStage | ''>(choices.length === 1 ? choices[0] : '');
  const [reason, setReason] = useState('');
  const needs = stage ? statusNeeds(stage, lead) : [];
  const known = phones.find((p) => p.keep);
  return (
    <Sheet title="Change status" sub={`${lead.name}, now ${CRM_STAGE_LABEL[lead.stage]}`} onClose={onClose}>{(close) => (
      <ActionForm action={statusForm} className="sheet-f" onOk={(message) => { showToast(message); onSaved(); close(); }}>
        {lead.leadId ? <input type="hidden" name="lead_id" value={lead.leadId} /> : <input type="hidden" name="facility_lead_id" value={lead.facilityId ?? ''} />}
        <fieldset><legend className="lbl">New status</legend><div className="picks">
          {choices.map((s) => <label key={s} className="pick"><input type="radio" name="stage" value={s} required checked={stage === s} onChange={() => setStage(s)} />{CRM_STAGE_LABEL[s]}</label>)}
        </div></fieldset>
        {needs.includes('contact') && <fieldset className="sheet-g"><legend className="lbl">Who are you dealing with?</legend>
          <div className="field"><label htmlFor="st-name">Name</label><input id="st-name" name="contact_name" required maxLength={200} defaultValue={known?.person ?? ''} autoComplete="off" /></div>
          <div className="field"><label htmlFor="st-phone">Phone</label><input id="st-phone" name="contact_phone" required maxLength={50} inputMode="tel" defaultValue={known?.show ?? ''} autoComplete="off" /></div>
        </fieldset>}
        {needs.includes('deal') && <fieldset className="sheet-g"><legend className="lbl">The quote</legend>
          <div className="field"><label htmlFor="st-value">Value (₹)</label><input id="st-value" name="expected_value_inr" required inputMode="numeric" placeholder="25,00,000" autoComplete="off" /></div>
          <div className="field"><label htmlFor="st-close">Expected to close on</label><input id="st-close" name="expected_close_on" type="date" required min={todayIST()} /></div>
        </fieldset>}
        {needs.includes('reason') && <fieldset><legend className="lbl">Why was it lost?</legend><div className="picks">
          {REASONS.map((r) => <button key={r} type="button" className="pick" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}
        </div>
          <input name="lost_reason" required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" placeholder="Or write the reason" />
        </fieldset>}
        {stage === 'won' && <p className="callout">Won is final: it creates a project and the status cannot be changed afterwards.</p>}
        <button className="btn primary big">{stage === 'won' ? 'Mark as won' : 'Save status'}</button>
      </ActionForm>)}
    </Sheet>
  );
}
