import BrandIcon from '../BrandIcon';

const CHECKS: [string, string][] = [
  ['Is the company open', 'Checked against the company register and Google Maps. Units we find closed are removed.'],
  ['How big is the roof', 'Where we can match the building, you get its roof size from satellite data and a capacity estimate before you drive out.'],
  ['Does it have solar already', 'When we have reviewed a roof by eye, we flag any panels we saw. Every matched roof has a satellite view, so you can check it before you call.'],
];

export function CheckList() {
  return (
    <ul className="checklist">
      {CHECKS.map(([h, p]) => <li key={h}><BrandIcon name="check" size={20} /><div><h3>{h}</h3><p>{p}</p></div></li>)}
    </ul>
  );
}

const STEPS: [string, string][] = [
  ['Pick your pincode', 'Search or tap the map. Each one shows its lead count and rooftop capacity.'],
  ['Open the verified leads', 'Name, address, phone numbers where we have them, roof size and capacity.'],
  ['Call and track', 'Record each call, the electricity bill, the site visit and the proposal in one place.'],
];

export function HowSteps() {
  return (
    <ol className="howsteps">
      {STEPS.map(([h, p], i) => <li key={h}><span className="num" aria-hidden="true">{i + 1}</span><div><h3>{h}</h3><p>{p}</p></div></li>)}
    </ol>
  );
}

/** Answers come from what the code and data actually do. Items marked `todo` need the owner's answer and are
 * not rendered until it is written (no placeholder text on a live page). */
const FAQ: { q: string; a: React.ReactNode; todo?: boolean }[] = [
  // Source: ReserveForm submits seat="shared"; app/p/[pincode] treats a pincode as full at 3 shared seats.
  // TODO(owner): confirm, and say whether an exclusive seat can be bought.
  { q: 'Is my pincode exclusive?', a: 'A pincode is a shared seat: at most three EPCs can hold the same pincode on it.' },
  // Source: supabase/sql/03_pipeline.sql re-queues pincodes whose Google checks are older than 30 days.
  { q: 'How fresh is the data?', a: 'Business checks against Google Maps are queued for a re-check once they are 30 days old.' },
  // TODO(owner): replacement or credit policy for closed or wrong leads.
  { q: 'What if a lead is closed or wrong?', a: '', todo: true },
  // TODO(owner): minimum term and how to cancel.
  { q: 'How long is the contract? Can I cancel?', a: 'Plans are priced per pincode, per month.', todo: true },
  // TODO(owner): who calls, what is asked, and how many leads per pincode are phone-checked.
  // Phone checks are not done today (lead_verifications is empty): do not claim them anywhere until they are.
  { q: 'Has anyone called these companies?', a: 'No. We check records and satellite imagery, not whether a company wants solar. Your team makes the first call.' },
  { q: 'Does every lead have a phone number?', a: 'No. Coverage differs by area. Ask us how many leads in your pincode have a number before you claim it.' },
];

export function FaqSection() {
  return (
    <div className="faq">
      {FAQ.filter((f) => !f.todo).map(({ q, a }) => (
        <details key={q}><summary>{q}</summary><p>{a}</p></details>))}
    </div>
  );
}
