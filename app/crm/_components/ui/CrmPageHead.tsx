type Props = {
  /** Page title rendered as the single h1. */
  title: string;
  /** One-sentence description under the title. */
  description?: string;
  /**
   * Set when the page shows planning estimates (e.g. "kWp" or "kWh").
   * Renders helper text containing the word "illustrative" so planning
   * figures are never presented as verified data.
   */
  estimateKind?: string;
  /** Optional actions shown on the right of the header. */
  actions?: React.ReactNode;
};

/**
 * Pure helper: helper text marking planning figures as illustrative.
 * Kept here (not in lib/) so S7 adds no new lib modules; covered by
 * lib/__tests__/crm-s7.test.ts.
 */
export function illustrativeEstimateHint(kind: string): string {
  return `Planning ${kind} figures below are illustrative estimates, not verified system data.`;
}

/** Consistent CRM page header: h1, description and optional actions, on the shared `.pagehead` layout. */
export default function CrmPageHead({ title, description, estimateKind, actions }: Props) {
  return (
    <header className="pagehead">
      <div>
        <h1>{title}</h1>
        {description ? <p className="lede">{description}</p> : null}
        {estimateKind ? <p className="note" style={{ margin: '8px 0 0' }}><span className="tag est" style={{ marginLeft: 0, marginRight: 8 }}>Est</span>{illustrativeEstimateHint(estimateKind)}</p> : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </header>
  );
}
