import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import StatusPage from '@/components/StatusPage';
import { getJoinTrial } from '@/lib/trial';
import { isTrialToken } from '@/lib/trial-pure';
import JoinForm from './JoinForm';

/**
 * Public follow-up request for an expo trial. Token-only access via ?t=;
 * no sign-in, no session lookup. Server-rendered; the client form posts only
 * the token and the EPC's own details to a server action.
 */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Request your trial leads · SolarCircle',
  robots: { index: false, follow: false },
};

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const raw = (await searchParams).t;
  const token = typeof raw === 'string' ? raw : '';
  if (!isTrialToken(token)) notFound();
  const result = await getJoinTrial(token);
  if (result.status === 'unavailable') notFound();
  if (result.status === 'error') {
    return <StatusPage code="Temporarily unavailable" title="We could not load your trial right now"
      body="This is on our side, not your link. Please try again in a few minutes, or reply to the WhatsApp message you received from SolarCircle."
      actions={[{ href: `/join?t=${encodeURIComponent(token)}`, label: 'Try again', primary: true }]} />;
  }
  const t = result.trial;
  const count = t.leads.length;

  return (
    <main className="wrap band narrow" style={{ display: 'grid', gap: 20 }}>
      <p className="crumb"><Link href={`/t/${token}`}>← Back to your trial leads</Link></p>
      <header>
        <p className="eyebrow">SolarCircle · Global Solar Expo Chennai</p>
        <h1>Request {count === 1 ? 'this lead' : 'these leads'}</h1>
      </header>

      {count > 0 && (
        <section aria-label="Leads in this request">
          <p style={{ margin: '0 0 8px' }}>Your request covers {count === 1 ? 'this business' : `these ${count} businesses`} from your trial for pincode {t.pincode}:</p>
          <ol style={{ margin: 0, paddingLeft: 24, display: 'grid', gap: 8 }}>
            {t.leads.map((l, i) => (
              <li key={i}><b>{l.name || 'Business name not published'}</b>
                <span className="note" style={{ display: 'block' }}>{[l.activity, l.nearby ? `nearby pincode ${l.pincode}` : l.pincode].filter(Boolean).join(' · ')}</span></li>
            ))}
          </ol>
        </section>
      )}

      {/* Always the form component, so a no-JavaScript submit gets its own result back ("Request received");
          it shows the "already with us" confirmation itself when a request exists and none was just sent. */}
      <JoinForm token={token} pincode={t.pincode} leadCount={count} company={t.company} contactName={t.contactName} requested={result.requested} />

      <section aria-label="What this request means">
        <p className="note" style={{ margin: 0 }}>
          This is a request for follow-up, not a confirmed project or an exclusive territory. The SolarCircle team, or an EPC
          representative working with us, may contact you on the number you give. Technical and commercial feasibility, ownership,
          electricity consumption, roof condition and the customer&apos;s interest still need your own verification.
        </p>
      </section>
    </main>
  );
}
