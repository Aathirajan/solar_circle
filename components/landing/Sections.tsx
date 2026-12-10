import BrandIcon from '../BrandIcon';

const PAINS: [string, string][] = [
  ['Lists full of companies that shut down years ago', 'Every lead is checked against the company register and Google Maps. Closed and dormant units are removed before you see them.'],
  ['Site visits to roofs too small to quote', 'Each lead comes with its roof footprint from satellite data and a capacity estimate, so you know the size before you drive out.'],
  ['Pitching a factory that already has panels', 'Roofs with panels visible on satellite imagery are flagged, and top leads are phone-checked before hand-over.'],
];

export function PainCards() {
  return (
    <ul className="pains">
      {PAINS.map(([problem, fix]) => (
        <li key={problem} className="pain">
          <p className="pain-p"><BrandIcon name="x" size={16} />{problem}</p>
          <p className="pain-f"><BrandIcon name="check" size={16} /><span><b>SolarCircle:</b> {fix}</span></p>
        </li>))}
    </ul>
  );
}

const STEPS: [string, string][] = [
  ['Pick your pincode', 'Search or tap the map. Each one shows its leads, capacity and price.'],
  ['Unlock verified rooftops', 'Name, address, roof size and capacity for every lead, as CSV or in the CRM.'],
  ['Call owners worth calling', 'Work open businesses with big roofs and track every follow-up and site visit.'],
];

export function HowStrip() {
  return (
    <ol className="howstrip">
      {STEPS.map(([h, p], i) => (
        <li key={h}><span className="howstrip-n num">{i + 1}</span><div><h3>{h}</h3><p>{p}</p></div></li>))}
    </ol>
  );
}

/** Answers come from what the code and data actually do. Items marked `todo` need the owner's answer and are
 * not rendered until it is written (no placeholder text on a live page). */
const FAQ: { q: string; a: React.ReactNode; todo?: boolean }[] = [
  // Source: ReserveForm submits seat="shared"; app/p/[pincode] treats a pincode as full at 3 shared seats.
  // TODO(owner): confirm, and say whether an exclusive seat can be bought.
  { q: 'Is my pincode exclusive?', a: 'The expo plan is a shared seat: at most three EPCs can hold the same pincode on it.' },
  // Source: supabase/sql/03_pipeline.sql re-queues pincodes whose Google checks are older than 30 days.
  { q: 'How fresh is the data?', a: 'Business checks against Google Maps are queued for a re-check once they are 30 days old. Every lead shows the date of its roof imagery, which varies by area.' },
  // TODO(owner): replacement or credit policy for closed or wrong leads.
  { q: 'What if a lead is closed or wrong?', a: '', todo: true },
  // TODO(owner): minimum term and how to cancel.
  { q: 'How long is the contract? Can I cancel?', a: 'Plans are priced per pincode, per month.', todo: true },
  // TODO(owner): who calls, what is asked, and how many leads per pincode are phone-checked.
  { q: 'How does phone-checking work?', a: 'Top leads are phone-checked before hand-over, because panels installed after the imagery date do not show from space.', todo: true },
];

export function FaqSection() {
  return (
    <div className="faq">
      {FAQ.filter((f) => !f.todo).map(({ q, a }) => (
        <details key={q}><summary>{q}</summary><p>{a}</p></details>))}
    </div>
  );
}
