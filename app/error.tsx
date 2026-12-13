'use client';

/** Route-level failure UI: retry the render, or bail out to territories. Plain anchor so it works even if the router is broken. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="wrap band status narrow" role="alert">
      <p className="code">Error · page could not load</p>
      <h1>Something went wrong</h1>
      <p className="lede">This page could not be loaded. Try again in a moment.{error.digest ? ` If it keeps happening, send us this code: ${error.digest}.` : ''}</p>
      <div className="acts">
        <button className="btn primary" onClick={() => reset()}>Try again</button>
        <a className="btn" href="/">Back to territories</a>
      </div>
    </main>
  );
}
