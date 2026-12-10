import StatusPage from '@/components/StatusPage';

export default function NotFound() {
  return <StatusPage code="404 · lead not found" title="This lead doesn't exist"
    body="It may have been removed or merged with a duplicate registration. Your subscribed pincodes are on your account page."
    actions={[{ href: '/', label: 'All territories', primary: true }, { href: '/account', label: 'My account' }]} />;
}
