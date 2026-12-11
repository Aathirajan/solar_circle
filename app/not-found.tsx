import StatusPage from '@/components/StatusPage';

export default function NotFound() {
  return <StatusPage code="404 · page not found" title="This page doesn't exist"
    body="It may have moved, or the address has a typo. Start back at the territory map."
    actions={[{ href: '/', label: 'All territories', primary: true }, { href: '/login', label: 'Sign in' }]} />;
}
