'use client';
import { reserve } from '@/app/p/[pincode]/actions';
import type { FormResult } from '@/lib/form-result';
import { useFormAction } from '@/lib/use-form-action';
import { SALES_WHATSAPP, hasRealNumber, waHref } from '@/lib/contact';
import Link from 'next/link';

const send = async (_: FormResult, f: FormData): Promise<FormResult> => {
  const r = await reserve({}, f);
  return { ok: !!r.ok, message: r.error ?? '' };
};

export default function ReserveForm({ pincode }: { pincode: string }) {
  const { state, pending, onSubmit } = useFormAction(send);
  if (state?.ok) return (
    <div className="stack">
      <p className="msg" role="status">Request received for {pincode}. We will call you to confirm your start date.</p>
      {hasRealNumber(SALES_WHATSAPP) && <a className="btn primary" href={waHref(SALES_WHATSAPP, `Hi SolarCircle, I just requested pincode ${pincode}.`)} target="_blank" rel="noopener noreferrer">Tell us on WhatsApp for a faster reply</a>}
    </div>
  );
  return (
    <form onSubmit={onSubmit} className="stack">
      <input type="hidden" name="pincode" value={pincode} />
      {/* One plan only. The request is stored as the existing non-exclusive seat value; the reserve action is unchanged. */}
      <input type="hidden" name="seat" value="shared" />
      <label htmlFor="company">Company</label><input id="company" name="company" required autoComplete="organization" />
      <label htmlFor="contact">Your name</label><input id="contact" name="contact" required autoComplete="name" />
      <label htmlFor="phone">Phone</label><input id="phone" name="phone" required inputMode="tel" autoComplete="tel" />
      <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" />
      <label htmlFor="message">Anything we should know</label><textarea id="message" name="message" rows={3} />
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', height: 0, overflow: 'hidden' }}>
        <label htmlFor="website">Website</label><input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <p className="note">We use these details to contact you about this pincode. See <Link href="/privacy">Privacy</Link>.</p>
      {state && <p className="err" role="alert">{state.message}</p>}
      <button className="btn primary" disabled={pending}>{pending ? 'Sending…' : 'Request reservation'}</button>
    </form>
  );
}
