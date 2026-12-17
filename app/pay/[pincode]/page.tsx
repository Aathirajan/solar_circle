import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import qrcode from 'qrcode-generator';
import ActionForm from '@/components/ActionForm';
import { SALES_PHONE, SALES_WHATSAPP, hasRealNumber, telHref, waHref } from '@/lib/contact';
import { inr } from '@/lib/format';
import { payOffer } from '@/lib/payments';
import { upiLink, upiPayee } from '@/lib/seats-pure';
import { db } from '@/lib/supabase/admin';
import { loginHref } from '@/lib/next-path';
import { getViewer } from '@/lib/viewer';
import { submitUpi } from './actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Pay by UPI · SolarCircle', robots: { index: false } };
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default async function Pay({ params }: { params: Promise<{ pincode: string }> }) {
  const { pincode } = await params;
  if (!/^\d{6}$/.test(pincode)) notFound();
  const v = await getViewer();
  if (!v.userId) redirect(loginHref(`/pay/${pincode}`));
  const offer = v.orgId ? await payOffer(v.orgId, pincode) : null;
  const payee = upiPayee();
  // `error` here means supabase/sql/20 is not applied: never take money we cannot record.
  const { data: past, error } = v.orgId
    ? await db().from('upi_payments').select('utr, amount_inr, status').eq('org_id', v.orgId).eq('pincode', pincode).order('created_at', { ascending: false }).limit(5)
    : { data: null, error: null };
  if (!offer || !payee || error) return (
    <main className="wrap band narrow"><h1>Pay for {pincode}</h1>
      <p>{offer ? 'Online UPI payment is not ready yet.' : 'We have not opened this pincode for your company yet.'}</p>
      <p>Call <a href={telHref(SALES_PHONE)}>{SALES_PHONE}</a> and we will set it up.</p>
      <p><Link href={`/p/${pincode}`}>Back to {pincode}</Link></p></main>
  );
  const waiting = past?.find((x) => x.status === 'submitted');
  const link = upiLink(payee, offer.amount, `SolarCircle ${pincode}`);
  const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
  return (
    <main className="wrap band narrow">
      <p className="crumb"><Link href={`/p/${pincode}`}>{pincode}</Link> / Pay</p>
      <h1>Pay {inr(offer.amount)} for one month</h1>
      <p>One {offer.seat} seat on pincode {pincode}. {offer.live && offer.endsOn
        ? `Your ${offer.trial ? 'free trial' : 'seat'} runs until ${day(offer.endsOn)}; the paid month is added after it.`
        : offer.live ? 'Your seat is active.' : 'Your month starts on the day we confirm the payment.'} It does not renew by itself.</p>
      {past?.[0]?.status === 'rejected' && <p className="err" role="alert">We could not find a payment with reference {past[0].utr}. Check the number and send it again, or call {SALES_PHONE}.</p>}
      {waiting ? (
        <div className="panel stack" role="status"><h2>We are checking your payment</h2>
          <p>{inr(waiting.amount_inr)}, UPI reference {waiting.utr}. Please do not pay again.</p>
          {hasRealNumber(SALES_WHATSAPP) && <a className="btn primary" style={{ justifySelf: 'start' }} target="_blank" rel="noopener noreferrer" href={waHref(SALES_WHATSAPP, `Hi SolarCircle, I paid ${inr(waiting.amount_inr)} for pincode ${pincode}. UPI reference ${waiting.utr}.`)}>Tell us on WhatsApp</a>}
        </div>
      ) : (
        <div className="two">
          <section className="panel stack"><h2>1. Pay by UPI</h2>
            <div className="upi-qr" role="img" aria-label={`UPI QR code to pay ${inr(offer.amount)} to ${payee.vpa}`} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ scalable: true, margin: 4 }) }} />
            <p>Scan with any UPI app, or pay <b>{payee.vpa}</b> ({payee.name}).</p>
            <a className="btn" href={link}>Open my UPI app</a>
          </section>
          <section className="panel"><h2>2. Send us the reference</h2>
            <ActionForm action={submitUpi} className="stack">
              <input type="hidden" name="pincode" value={pincode} />
              <label htmlFor="utr">12-digit UPI reference number</label>
              <input id="utr" name="utr" required inputMode="numeric" autoComplete="off" maxLength={16} aria-describedby="utr-help" />
              <p className="note" id="utr-help">Your UPI app shows it on the payment receipt, as UTR or UPI transaction ID.</p>
              <button className="btn primary">I have paid</button>
            </ActionForm>
          </section>
        </div>
      )}
    </main>
  );
}
