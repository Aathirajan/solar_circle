import ActionForm from '@/components/ActionForm';
import { dealForm } from '../../form-actions';

/** Deal value and expected close: what the Quote sent status asks for. */
export default function DealForm({ orgId, leadId, value, closeOn }: { orgId: string; leadId: string; value: number | null; closeOn: string | null }) {
  return (
    <ActionForm action={dealForm} className="stack">
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="lead_id" value={leadId} />
      <label htmlFor="deal-value">Expected value (₹)</label>
      <input id="deal-value" name="expected_value_inr" type="number" min={0} step="any" defaultValue={value ?? ''} />
      <label htmlFor="deal-close">Expected close date</label>
      <input id="deal-close" name="expected_close_on" type="date" defaultValue={closeOn ?? ''} />
      <button className="btn">Save deal</button>
    </ActionForm>
  );
}
