'use client';

/** The browser's own PDF writer keeps text selectable and logos sharp. */
export default function PrintButton() {
  return <button type="button" className="btn primary" onClick={() => window.print()}>Save as PDF</button>;
}
