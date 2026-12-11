import { getViewer } from '@/lib/viewer';
import CrmNav from './_components/ui/CrmNav';

/** Shared CRM chrome: the section bar above every CRM page, shown only to members of an organization
 * (signed-out visitors just see each page's own sign-in prompt). Display only: each page keeps its own gate. */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const v = await getViewer();
  return (<>{v.userId && v.orgId && <CrmNav />}{children}</>);
}
