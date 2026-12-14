import type { Metadata } from 'next';
import Link from 'next/link';
import { SALES_PHONE, telHref } from '@/lib/contact';

export const metadata: Metadata = { title: 'Terms of use · SolarCircle', description: 'The rules for using SolarCircle leads, estimates and CRM.' };

// TODO(owner): legal business name and address, minimum term, cancellation, refunds and wrong-lead credits. Add them here once decided.
export default function Terms() {
  return (
    <main className="wrap band narrow">
      <h1>Terms of use</h1>
      <p className="note">Last updated 14 December 2026</p>
      <h2>What you get</h2>
      <p>A seat opens the leads we hold for one pincode, with roof estimates, company checks, contact details where we have them, and the CRM. A pincode can have up to three shared seats, unless we agree an exclusive seat with you.</p>
      <h2>Price and length</h2>
      <p>Seats are priced per pincode, per month. We confirm the price, start date and cancellation terms with you in writing before your seat starts. A free trial closes by itself after its last day, and you pay only if you want to continue. A UPI payment covers one month and does not renew by itself.</p>
      <h2>What a lead is, and is not</h2>
      <ul>
        <li>A lead is a company that may suit rooftop solar. It has not asked for a quote, and we do not promise it will buy.</li>
        <li>Roof size, capacity, energy and savings are estimates. Confirm them with a site visit and the electricity bill before you quote.</li>
        <li>Satellite pictures can be out of date. A roof may already have solar, or belong to another business.</li>
        <li>Phone numbers and company details can change or be wrong.</li>
      </ul>
      <h2>Using the data fairly</h2>
      <ul>
        <li>Use leads for your own solar sales only. Do not resell, publish or pass on the list.</li>
        <li>Follow the rules on sales calls and messages, and stop when a company asks you to.</li>
        <li>Do not say that a company asked for solar, or that SolarCircle or any government body endorses your offer.</li>
        <li>Do not copy data from the site with automated tools.</li>
      </ul>
      <h2>Your account</h2>
      <p>Keep your sign-in email secure, and invite only people who work with you. What you enter in the CRM is yours. We may pause an account that breaks these terms.</p>
      <h2>Contact</h2>
      <p>Call <a href={telHref(SALES_PHONE)}>{SALES_PHONE}</a>. See also our <Link href="/privacy">privacy page</Link>.</p>
    </main>
  );
}
