'use client';
import { useState } from 'react';
import LogoField from '@/components/LogoField';
import { DEFAULT_YIELD, type BrandKit } from '@/lib/proposal-pure';
import { useFormAction } from '@/lib/use-form-action';
import { saveBrandKit } from './actions';

export default function BrandForm({ kit, canEdit }: { kit: BrandKit | null; canEdit: boolean }) {
  const { state, pending, onSubmit } = useFormAction(saveBrandKit);
  const [logo, setLogo] = useState(kit?.logo ?? null);
  const [primary, setPrimary] = useState(kit?.primary_color || '#0a3b2a');
  const [accent, setAccent] = useState(kit?.accent_color || '#b8e62e');
  return (
    <form onSubmit={onSubmit}>
      <fieldset disabled={!canEdit} className="form-grid">
        <label>Company name<input name="company_name" maxLength={200} defaultValue={kit?.company_name ?? ''} /></label>
        <label>Tagline<input name="tagline" maxLength={200} defaultValue={kit?.tagline ?? ''} /></label>
        <LogoField name="logo" label="Logo" value={logo} onChange={setLogo} />
        <div className="pair">
          <label>Main colour<input name="primary_color" type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} /></label>
          <label>Highlight colour<input name="accent_color" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /></label>
        </div>
        <label className="wide">About your company<textarea name="about" rows={4} maxLength={900} defaultValue={kit?.about ?? ''} placeholder="Experience, completed projects, warranties you offer" /></label>
        <label>Phone<input name="phone" defaultValue={kit?.phone ?? ''} /></label>
        <label>Email<input name="email" type="email" defaultValue={kit?.email ?? ''} /></label>
        <label>Website<input name="website" defaultValue={kit?.website ?? ''} /></label>
        <label>Address<input name="address" defaultValue={kit?.address ?? ''} /></label>
        <div className="wide">
          <h2>Standard rates</h2>
          <p className="note">Every proposal starts from these, and you can change them on each one. Without a price and a tariff, the brochure leaves out cost and savings.</p>
        </div>
        <label>Price per kWp (₹)<input name="price_per_kwp" type="number" min={1} step="any" defaultValue={kit?.price_per_kwp ?? ''} /></label>
        <label>Client&apos;s tariff (₹ per kWh)<input name="tariff" type="number" min={0.01} step="any" defaultValue={kit?.tariff ?? ''} /></label>
        <label>Yearly output per kWp (kWh)<input name="yield_kwh" type="number" min={1} step="any" defaultValue={kit?.yield_kwh ?? ''} placeholder={String(DEFAULT_YIELD)} /></label>
        <div className="wide"><button className="btn primary" disabled={pending}>{pending ? 'Saving…' : 'Save brand kit'}</button></div>
      </fieldset>
      {state && <p className={state.ok ? 'msg' : 'err'} role="status">{state.message}</p>}
    </form>
  );
}
