import Link from 'next/link';

/** Shared shape for status pages (404s and locked/unauthorized states).
 * Hash links render as plain anchors: Next.js client navigation drops
 * cross-page hashes, so the browser must handle the scroll itself. */
export default function StatusPage({ code, title, body, actions, section }: {
  code: string; title: string; body: string;
  actions: { href: string; label: string; primary?: boolean }[]; section?: boolean;
}) {
  const inner = (<>
    <p className="code">{code}</p>
    {section ? <h2>{title}</h2> : <h1>{title}</h1>}
    <p className="lede" style={{ maxWidth: '60ch' }}>{body}</p>
    <div className="acts">
      {actions.map((a) => a.href.includes('#')
        ? <a key={a.href + a.label} href={a.href} className={a.primary ? 'btn primary' : 'btn'}>{a.label}</a>
        : <Link key={a.href + a.label} href={a.href} className={a.primary ? 'btn primary' : 'btn'}>{a.label}</Link>)}
    </div>
  </>);
  return section
    ? <section className="panel status" style={{ marginTop: 24 }}>{inner}</section>
    : <main className="wrap band status narrow">{inner}</main>;
}
