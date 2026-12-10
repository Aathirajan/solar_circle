import StatusPage from '@/components/StatusPage';

export default function NotFound() {
  return <StatusPage code="404 · territory not found" title="No such pincode in the database"
    body="Territories cover 385 pincodes across 25 Tamil Nadu corporations. Check the pincode and try again from the full list."
    actions={[{ href: '/', label: 'All territories', primary: true }]} />;
}
