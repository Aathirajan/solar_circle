import { redirect } from 'next/navigation';

/** Follow-ups are now the first thing on Today. Kept for old links and bookmarks. */
export default function TasksPage() { redirect('/crm'); }
