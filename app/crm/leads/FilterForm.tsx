'use client';
/** Filters that apply as soon as a choice is made. Still a plain GET form, so it works without JavaScript and stays bookmarkable. */
export default function FilterForm({ children }: { children: React.ReactNode }) {
  return (
    <form method="get" className="filters" role="search" aria-label="Filter leads"
      onChange={(e) => { if ((e.target as HTMLElement).matches('select, input[type=checkbox]')) e.currentTarget.requestSubmit(); }}>{children}</form>
  );
}
