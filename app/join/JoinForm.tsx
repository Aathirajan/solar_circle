'use client';
import { useActionState, useState } from 'react';
import { submitJoin, type JoinState } from './actions';
import JoinConfirmation from './JoinConfirmation';
import { joinView } from '../../lib/join-pure';

const fieldStyle = { display: 'grid', gap: 4 } as const;

/** EPC request form. Sends only the token and the EPC's own details; never lead ids. */
export default function JoinForm({ token, pincode, leadCount, company, contactName, requested }: {
  token: string; pincode: string; leadCount: number; company: string | null; contactName: string | null; requested: boolean;
}) {
  const [state, action, pending] = useActionState<JoinState, FormData>(submitJoin, { status: 'idle' });
  // Controlled so React's post-action form reset never wipes what the EPC typed.
  const [v, setV] = useState({ company: company ?? '', contact_name: contactName ?? '', phone: '', message: '' });
  const on = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((o) => ({ ...o, [k]: e.target.value }));

  const view = joinView(state, requested, leadCount);
  if (view.kind === 'confirm') {
    return <JoinConfirmation pincode={pincode} leadCount={view.leadCount} already={view.already} />;
  }
  if (view.kind === 'unavailable') {
    return <p className="err" role="alert">This trial link is no longer available, so the request could not be recorded. Reply to the WhatsApp message you received from SolarCircle and we will help.</p>;
  }
  const errors = state.status === 'invalid' ? state.errors : {};

  return (
    <form action={action} className="panel stack" noValidate style={{ display: 'grid', gap: 12 }}>
      <input type="hidden" name="t" value={token} />
      <div style={fieldStyle}>
        <label htmlFor="jcompany">Company</label>
        <input id="jcompany" name="company" value={v.company} onChange={on('company')} required maxLength={200} autoComplete="organization"
          aria-invalid={!!errors.company} aria-describedby={errors.company ? 'jcompany-err' : undefined} />
        {errors.company && <span id="jcompany-err" className="err">{errors.company}</span>}
      </div>
      <div style={fieldStyle}>
        <label htmlFor="jcontact">Your name</label>
        <input id="jcontact" name="contact_name" value={v.contact_name} onChange={on('contact_name')} required maxLength={200} autoComplete="name"
          aria-invalid={!!errors.contactName} aria-describedby={errors.contactName ? 'jcontact-err' : undefined} />
        {errors.contactName && <span id="jcontact-err" className="err">{errors.contactName}</span>}
      </div>
      <div style={fieldStyle}>
        <label htmlFor="jphone">WhatsApp / mobile number</label>
        <input id="jphone" name="phone" value={v.phone} onChange={on('phone')} required inputMode="tel" autoComplete="tel" placeholder="98400 12345"
          aria-invalid={!!errors.phone} aria-describedby={errors.phone ? 'jphone-err' : undefined} />
        {errors.phone && <span id="jphone-err" className="err">{errors.phone}</span>}
      </div>
      <div style={fieldStyle}>
        <label htmlFor="jmessage">Anything we should know (optional)</label>
        <textarea id="jmessage" name="message" value={v.message} onChange={on('message')} rows={3} maxLength={1000}
          aria-invalid={!!errors.message} aria-describedby={errors.message ? 'jmessage-err' : undefined} />
        {errors.message && <span id="jmessage-err" className="err">{errors.message}</span>}
      </div>
      {state.status === 'error' && <p className="err" role="alert">We could not record your request just now. Please try again in a minute.</p>}
      <button className="btn primary big" disabled={pending} style={{ justifySelf: 'start' }}>
        {pending ? 'Sending…' : `Request ${leadCount === 1 ? 'this lead' : 'these leads'}`}
      </button>
    </form>
  );
}
