export default function Loading() {
  return (
    <main className="wrap band" aria-busy="true" aria-label="Loading pincode">
      <div className="skel" style={{ height: 44, width: 'min(520px,80%)' }} />
      <div className="metrics" style={{ marginTop: 24 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i}><div className="skel" style={{ height: 28, width: '55%' }} /></div>)}
      </div>
      <div className="skel" style={{ height: 460 }} />
    </main>
  );
}
