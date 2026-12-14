import type { Metadata } from 'next';
import { SALES_PHONE, SALES_WHATSAPP, telHref, waHref } from '@/lib/contact';

export const metadata: Metadata = { title: 'Privacy · SolarCircle', description: 'What SolarCircle stores, where it comes from and how to have it removed.' };

/** Describes what the code does today. Change it in the same commit as any change to what is stored or who receives it. */
export default function Privacy() {
  return (
    <main className="wrap band narrow">
      <h1>Privacy</h1>
      <p className="note">Last updated 14 December 2026</p>
      <h2>What we store about our customers</h2>
      <ul>
        <li><b>Sign-in:</b> your email address. We email you a link, so there is no password.</li>
        <li><b>Company profile:</b> company name, and the phone number and GSTIN if you add them.</li>
        <li><b>Pincode requests:</b> the company, name, phone, email and message you send us.</li>
        <li><b>Your CRM:</b> the contacts, calls, notes, electricity bill figures, logo and proposals you enter. We show them to your workspace only. Our admins can reach them when running the service.</li>
        <li><b>Payments:</b> the amount and the UPI reference number you send us. We never see your UPI PIN or bank login.</li>
        <li><b>Security records:</b> a log of account actions such as invites and payments, and a daily count per internet address that stops form abuse.</li>
      </ul>
      <p>The savings calculator works in your browser. The bill amount you type is not sent to us.</p>
      <h2>Where factory details come from</h2>
      <p>Company records come from Udyam and MCA data published by the Government of India. Phones and emails come from companies&apos; own websites, public business directories and Apollo.io. Roof details come from satellite and map data. Some lead pages also show the phone number on a company&apos;s Google Maps listing.</p>
      <p>We share these details with solar companies that subscribe to the pincode.</p>
      <h2>If your company is listed</h2>
      <p>Contact us to correct your details or to have your phone numbers and emails removed.</p>
      <h2>Who helps us run the service</h2>
      <p>Supabase stores the database, in Mumbai. Vercel hosts the website. Maps and satellite pictures load from Google, Esri and OpenFreeMap, which receive your internet address when a map opens.</p>
      <p>We do not sell customer account details or CRM records.</p>
      <h2>Cookies</h2>
      <p>We use cookies to keep you signed in. Google may set its own when a Google map opens. We do not use advertising cookies.</p>
      <h2>How long we keep it</h2>
      <p>We keep account and CRM records until you ask us to delete them. We may keep records that the law requires.</p>
      <h2>Contact</h2>
      <p>Call <a href={telHref(SALES_PHONE)}>{SALES_PHONE}</a> or <a href={waHref(SALES_WHATSAPP, 'Hi SolarCircle, I have a privacy request.')} target="_blank" rel="noopener noreferrer">message us on WhatsApp</a> to see, correct or delete your details.</p>
    </main>
  );
}
