import Link from 'next/link';

type Props = {
  /** Heading shown for the empty state. */
  title: string;
  /** Supporting copy. Keep it to one short sentence. */
  body?: string;
  /** Where the actionable next step goes. */
  actionHref: string;
  /** Label for the next-step button. Rendered visibly and as the aria-label. */
  actionLabel: string;
};

/**
 * CRM empty state with exactly one actionable next step.
 * Uses global `.panel` + `.note` + `.btn` classes; no local CSS.
 */
export default function CrmEmpty({ title, body, actionHref, actionLabel }: Props) {
  return (
    <div className="panel">
      <h2>{title}</h2>
      {body ? <p className="note">{body}</p> : null}
      <p>
        <Link className="btn primary" href={actionHref} aria-label={actionLabel}>
          {actionLabel}
        </Link>
      </p>
    </div>
  );
}
