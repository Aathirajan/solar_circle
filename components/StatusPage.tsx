import Link from 'next/link';

/** Shared shape for status pages (404s and locked/unauthorized states).
 * Hash links render as plain anchors: Next.js client navigation drops
 * cross-page hashes, so the browser must handle the scroll itself. */
export default function StatusPage({ code, title, body, actions, section }: {
  code: string; title: string; body: string;
  actions: { href: string; label: string; primary?: boolean }[]; section?: boolean;
}) {
  const inner = (<>
    <p className="note" style={{ fontSize: 13, letterSpacing: '.08em' }}>{code}</p>
    <h1 style={{ fontSize: 'clamp(28px,3.4vw,40px)', margin: '6px 0 10px' }}>{title}</h1>
    <p>{body}</p>
    <p style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
      {actions.map((a) => a.href.includes('#')
        ? <a key={a.href + a.label} href={a.href} className={a.primary ? 'btn primary' : 'btn'}>{a.label}</a>
        : <Link key={a.href + a.label} href={a.href} className={a.primary ? 'btn primary' : 'btn'}>{a.label}</Link>)}
    </p>
  </>);
  return section
    ? <section className="panel" style={{ marginTop: 22 }}>{inner}</section>
    : <main className="wrap band" style={{ maxWidth: 640 }}>{inner}</main>;
}
