import Link from 'next/link';
import { CALL_OUTCOME, INTEREST, labelOf } from '@/lib/crm-solar';
import type { CrmMe } from '@/lib/crm-stages';
import { num } from '@/lib/format';
import type { Phone } from '@/lib/lead-phones';
import { leadHref } from '@/lib/work-leads';
import type { WorkLead } from '@/lib/work-leads-pure';
import type { Viewer } from '@/lib/viewer';
import { bucketFollowup } from '../activity/followups';
import LeadActions from './LeadActions';

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

/** Only what the buttons need goes to the browser. */
export const actLead = (l: WorkLead) => ({ leadId: l.leadId, facilityId: l.facilityId, name: l.name, stage: l.stage, ownerId: l.ownerId, hasContact: l.hasContact, hasDeal: l.hasDeal, interest: l.interest, due: l.due });

function DueBadge({ due }: { due: string | null }) {
  const b = bucketFollowup(due);
  if (b === 'overdue') return <span className="badge warn">Follow-up was due {day(due!)}</span>;
  if (b === 'due-today') return <span className="badge prime">Follow-up today</span>;
  return b === 'upcoming' ? <span className="badge">Call again {day(due!)}</span> : null;
}

/** Leads as rows with Call and Status, the same on every screen size. */
export default function LeadList({ leads, phones, v, me, team = {} }: { leads: WorkLead[]; phones: Map<string, Phone[]>; v: Viewer; me: CrmMe; team?: Record<string, string> }) {
  return (
    <ul className="worklist">
      {leads.map((l) => {
        const href = leadHref(v, l);
        const last = l.calls ? `${labelOf(CALL_OUTCOME, l.calls.lastOutcome) ?? 'Called'}${l.calls.lastAt ? `, ${day(l.calls.lastAt)}` : ''}` : null;
        const owner = l.ownerId && l.ownerId !== me.userId ? team[l.ownerId] ?? 'a teammate' : null;
        return (
          <li key={l.key}>
            <div className="work-main">
              {href ? <Link href={href} className="work-name">{l.name}</Link> : <b className="work-name">{l.name}</b>}
              <span className="note">{[l.contactName, l.place ? `${l.place} ${l.pincode}` : l.pincode, l.kwp ? `about ${num(l.kwp)} kWp` : null].filter(Boolean).join(' · ')}</span>
              {(last || owner) && <span className="note">{[last, owner && `With ${owner}`].filter(Boolean).join(' · ')}</span>}
            </div>
            <div className="work-tags">
              <DueBadge due={l.stage === 'lost' ? null : l.due} />
              {l.interest && <span className={l.interest === 'hot' ? 'badge on' : 'badge'}>{labelOf(INTEREST, l.interest)}</span>}
              {l.skip && l.stage === 'new' && <span className="badge warn">{l.skip}</span>}
            </div>
            <LeadActions lead={actLead(l)} phones={phones.get(l.key) ?? []} me={me} href={href} />
          </li>);
      })}
    </ul>
  );
}
