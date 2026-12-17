'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  ['/crm', 'Today'],
  ['/crm/leads', 'Leads'],
  ['/crm/pipeline', 'Board'],
  ['/crm/contacts', 'Contacts'],
  ['/crm/brand', 'Brand kit'],
] as const;

/** CRM section bar. Navigation only: every page still gates and loads its own data. */
export default function CrmNav() {
  const path = usePathname();
  return (
    <nav className="subnav" aria-label="CRM">
      <div className="wrap subnav-in">
        {TABS.map(([href, label]) => {
          const on = href === '/crm' ? path === '/crm' || path === '/crm/activities' : path === href || path.startsWith(`${href}/`);
          return <Link key={href} href={href} aria-current={on ? 'page' : undefined}>{label}</Link>;
        })}
      </div>
    </nav>
  );
}
