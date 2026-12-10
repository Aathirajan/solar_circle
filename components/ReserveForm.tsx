'use client';
import { useActionState } from 'react';
import { reserve, type ReserveState } from '@/app/p/[pincode]/actions';

export default function ReserveForm({ pincode, price }: { pincode: string; price: string }) {
  const [state, action, pending] = useActionState<ReserveState, FormData>(reserve, {});
  if (state.ok) return <p className="msg">Request received for {pincode}. We will call you to confirm your start date.</p>;
  return (
    <form action={action} className="stack">
      <input type="hidden" name="pincode" value={pincode} />
      {/* One plan only. The request is stored as the existing non-exclusive seat value; the reserve action is unchanged. */}
      <input type="hidden" name="seat" value="shared" />
      <p className="offer-note" style={{ margin: 0 }}><span className="offer">Expo offer</span> {price}</p>
      <label htmlFor="company">Company</label><input id="company" name="company" required autoComplete="organization" />
      <label htmlFor="contact">Your name</label><input id="contact" name="contact" required autoComplete="name" />
      <label htmlFor="phone">Phone</label><input id="phone" name="phone" required inputMode="tel" autoComplete="tel" />
      <label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" />
      <label htmlFor="message">Anything we should know</label><textarea id="message" name="message" rows={3} />
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', height: 0, overflow: 'hidden' }}>
        <label htmlFor="website">Website</label><input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      {state.error && <p className="err" role="alert">{state.error}</p>}
      <button className="btn primary" disabled={pending}>{pending ? 'Sending…' : 'Request reservation'}</button>
    </form>
  );
}
