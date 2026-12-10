/** Confirmation shown after a request, and on any later visit to the same link. No internal ids. */
export default function JoinConfirmation({ pincode, leadCount, already }: { pincode: string; leadCount: number; already: boolean }) {
  const leads = leadCount === 1 ? '1 lead' : `${leadCount} leads`;
  return (
    <section className="panel" role="status" style={{ display: 'grid', gap: 12 }}>
      <h2>{already ? 'Your request is already with us' : 'Request received'}</h2>
      <p className="msg" style={{ margin: 0 }}>
        {already ? 'We already have' : 'We have recorded'} your request for {leadCount > 0 ? `the ${leads} from this trial in pincode ${pincode}` : `leads in pincode ${pincode}`}.
      </p>
      <p style={{ margin: 0 }}>
        The SolarCircle team will contact you to talk through the leads and the options for pincode {pincode}. This is a request for
        follow-up: it does not reserve the territory or confirm any project.
      </p>
    </section>
  );
}
