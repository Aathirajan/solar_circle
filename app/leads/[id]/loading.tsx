export default function Loading() {
  return (
    <main className="wrap band" aria-busy="true" aria-label="Loading lead">
      <div className="skel" style={{ height: 40, width: 'min(480px,75%)' }} />
      <div className="metrics" style={{ marginTop: 22 }}>
        {[0, 1, 2, 3].map((i) => <div key={i}><div className="skel" style={{ height: 28, width: '60%' }} /></div>)}
      </div>
      <div className="two" style={{ marginTop: 24 }}>
        <div className="skel" style={{ height: 380 }} />
        <div className="skel" style={{ height: 380 }} />
      </div>
    </main>
  );
}
