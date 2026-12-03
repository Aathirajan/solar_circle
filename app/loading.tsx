/** Shown during client-side navigation while the next page's server data loads. */
export default function Loading() {
  return (
    <main className="wrap band" aria-busy="true" aria-label="Loading">
      <div className="skel" style={{ height: 40, width: 'min(420px,70%)' }} />
      <div className="metrics" style={{ marginTop: 22 }}>
        {[0, 1, 2, 3].map((i) => <div key={i}><div className="skel" style={{ height: 28, width: '60%' }} /></div>)}
      </div>
      <div className="skel" style={{ height: 420 }} />
    </main>
  );
}
