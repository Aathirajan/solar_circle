'use client';
import { useState } from 'react';
import LogoField from '@/components/LogoField';
import { DEFAULT_YIELD, type Proposal } from '@/lib/proposal-pure';
import { useFormAction } from '@/lib/use-form-action';
import { readClientBrand, saveProposal } from './actions';

export default function ProposalForm({ leadId, p }: { leadId: number; p: Proposal }) {
  const { state, pending, onSubmit } = useFormAction(saveProposal.bind(null, leadId));
  const [logo, setLogo] = useState(p.client_logo);
  const [color, setColor] = useState(p.client_color);
  const [site, setSite] = useState(p.client_website ?? '');
  const [found, setFound] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const read = async () => {
    setReading(true);
    const r = await readClientBrand(leadId, site).catch(() => ({ logo: null, color: null, message: 'No connection. Try again.' }));
    if (r.logo) setLogo(r.logo);
    if (r.color) setColor(r.color);
    setFound(r.message);
    setReading(false);
  };

  return (
    <form onSubmit={onSubmit}>
      <fieldset className="form-grid">
        <h2 className="wide">Their brand</h2>
        <label>Company name<input name="client_name" maxLength={200} defaultValue={p.client_name ?? ''} /></label>
        <label>Contact person<input name="contact_name" maxLength={200} defaultValue={p.contact_name ?? ''} /></label>
        <div className="wide with-btn">
          <label>Their website<input name="client_website" maxLength={200} value={site} onChange={(e) => setSite(e.target.value)} placeholder="company.in" /></label>
          <button type="button" className="btn" onClick={read} disabled={reading || !site.trim()}>{reading ? 'Reading…' : 'Get logo and colour'}</button>
        </div>
        {found && <p className="note wide" role="status">{found}</p>}
        <LogoField name="client_logo" label="Their logo" value={logo} onChange={setLogo} />
        <div className="field">
          <label htmlFor="client-color">Their colour</label>
          <input type="hidden" name="client_color" value={color ?? ''} />
          <input id="client-color" type="color" value={color ?? '#7a8a82'} onChange={(e) => setColor(e.target.value)} />
          {color ? <button type="button" className="btn small" onClick={() => setColor(null)}>Clear</button> : <span className="note">Not set</span>}
        </div>

        <h2 className="wide">The numbers</h2>
        <label>System size (kWp)<input name="kwp" type="number" min={0.1} step="any" defaultValue={p.kwp ?? ''} /></label>
        <label>Price per kWp (₹)<input name="price_per_kwp" type="number" min={1} step="any" defaultValue={p.price_per_kwp ?? ''} /></label>
        <label>Their tariff (₹ per kWh)<input name="tariff" type="number" min={0.01} step="any" defaultValue={p.tariff ?? ''} /></label>
        <label>Yearly output per kWp (kWh)<input name="yield_kwh" type="number" min={1} step="any" defaultValue={p.yield_kwh ?? ''} placeholder={String(DEFAULT_YIELD)} /></label>
        <label>Valid until<input name="valid_until" type="date" defaultValue={p.valid_until ?? ''} /></label>
        <label className="wide">Personal note (shown in the brochure)<textarea name="note" rows={3} maxLength={900} defaultValue={p.note ?? ''} /></label>
        <div className="wide"><button className="btn primary" disabled={pending}>{pending ? 'Saving…' : 'Save and update brochure'}</button></div>
      </fieldset>
      {state && <p className={state.ok ? 'msg' : 'err'} role="status">{state.message}</p>}
    </form>
  );
}
