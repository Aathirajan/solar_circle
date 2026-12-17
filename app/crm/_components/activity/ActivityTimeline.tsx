import Link from 'next/link';
import { stageNote } from '@/lib/crm-stages';

/**
 * Presentational activity list. No data fetching, no actions, no auth —
 * parents pass already-scoped rows. Safe to render anywhere.
 */

export type TimelineActivity = {
  id: string;
  type: string;
  body: string;
  lead_id: string | null;
  opportunity_id: string | null;
  occurred_at: string | null;
  due_at: string | null;
  done_at: string | null;
  created_at: string | null;
};

const TYPE_LABEL: Record<string, string> = {
  note: 'Note',
  call: 'Call',
  visit: 'Visit',
  whatsapp: 'WhatsApp',
  stage_change: 'Status',
  followup: 'Follow-up',
};

/** The conversion function writes a record id into its note; people only need to know what happened. */
export const activityBody = (body: string) => stageNote(body.replace(/^Converted from opportunity [0-9a-f-]{36}$/i, 'Work on this lead started'));
export function activityLabel(type: string): string {
  return TYPE_LABEL[type] ?? type;
}

function whenFor(a: TimelineActivity): string {
  const raw = a.occurred_at ?? a.created_at;
  if (!raw) return 'date unknown';
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return 'date unknown';
  return new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
}

export default function ActivityTimeline({ items }: { items: TimelineActivity[] }) {
  if (items.length === 0) {
    return <p className="note">No activities yet.</p>;
  }
  return (
    <ul className="plain">
      {items.map((a) => (
        <li key={a.id}>
          <span className="badge">{activityLabel(a.type)}</span>
          {a.type === 'followup' && !a.done_at ? (
            <span className="badge warn">open</span>
          ) : null}
          {a.body ? ` ${activityBody(a.body)}` : ''}
          <span className="sub">
            {whenFor(a)}
            {a.due_at ? ` · due ${new Date(a.due_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}` : ''}
            {a.lead_id && <> · <Link href={`/crm/leads/${a.lead_id}`}>Open lead</Link></>}
          </span>
        </li>
      ))}
    </ul>
  );
}
