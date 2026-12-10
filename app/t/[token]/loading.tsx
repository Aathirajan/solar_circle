export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Loading your trial">
      <section className="top band"><div className="wrap" style={{ maxWidth: 1000 }}>
        <div className="skel" style={{ height: 40, width: 'min(460px,85%)', opacity: 0.4 }} />
      </div></section>
      <div className="wrap band" style={{ maxWidth: 1000, display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))' }}>
        {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 320 }} />)}
      </div>
    </main>
  );
}
