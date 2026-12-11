import StatusPage from '@/components/StatusPage';

/** One message for missing, invalid, unknown and expired links (same wording as /t). */
export default function JoinUnavailable() {
  return <StatusPage code="Trial link unavailable" title="This trial link is not available"
    body="The link may have expired or may be incomplete. Reply to the WhatsApp message you received from SolarCircle and we will send you a fresh one."
    actions={[{ href: '/', label: 'Explore SolarCircle territories', primary: true }]} />;
}
