/** Shown during client-side navigation while the next page's server data loads. */
export default function Loading() {
  return (
    <main className="wrap band" aria-busy="true" aria-label="Loading">
      <div className="pagehead"><div className="skel" style={{ height: 32, width: 'min(420px,70%)' }} /></div>
      <div className="metrics">
        {[0, 1, 2, 3].map((i) => <div key={i}><div className="skel" style={{ height: 24, width: '60%' }} /></div>)}
      </div>
      <div className="skel" style={{ height: 420 }} />
      <p className="note" role="status" style={{ marginTop: 12 }}>Loading…</p>
    </main>
  );
}
