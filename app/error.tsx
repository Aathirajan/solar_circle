'use client';

/** Route-level failure UI: retry the render, or bail out to territories. Plain anchor so it works even if the router is broken. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="wrap band">
      <h1>Something went wrong</h1>
      <p className="note">{error.message || 'This page could not be loaded. It is usually a temporary data issue.'}</p>
      <p style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => reset()}>Try again</button>
        <a className="btn" href="/">Back to territories</a>
      </p>
    </main>
  );
}
