type Props = {
  /** Plain-text error message to announce. Callers pass an already-sanitised string. */
  error: string;
};

/**
 * CRM error state. Renders the global `.err` class inside role="alert"
 * so screen readers announce it immediately. No local CSS.
 */
export default function CrmError({ error }: Props) {
  return (
    <p className="err" role="alert">
      {error}
    </p>
  );
}
