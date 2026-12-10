type Props = {
  /** Number of skeleton rows to render. Defaults to 3. */
  rows?: number;
  /** Accessible label announced while loading. Defaults to "Loading". */
  label?: string;
};

/**
 * CRM loading skeleton. Uses the global `.skel` class; no local CSS.
 * Container carries role="status" so assistive tech announces it.
 */
export default function CrmLoading({ rows = 3, label = 'Loading' }: Props) {
  const count = Math.max(1, Math.min(12, Math.floor(rows)));
  return (
    <div role="status" aria-label={label} aria-live="polite">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="skel"
          aria-hidden="true"
          style={{ height: '2.75em', marginBottom: '12px' }}
        />
      ))}
      <span className="note" aria-hidden="true">
        {label}…
      </span>
    </div>
  );
}
