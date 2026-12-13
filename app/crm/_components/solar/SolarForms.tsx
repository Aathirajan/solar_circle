import ActionForm from '@/components/ActionForm';
import { CONNECTION, DELIVERY_STEPS, FINANCE, INTEREST, ROOF_OWNER, ROOF_TYPE, SALE_STEPS, TIMELINE, type CrmSolar } from '@/lib/crm-solar';
import { solarForm } from '../../form-actions';

type Props = { orgId: string; leadId: string; solar: Partial<CrmSolar> | null };

function Pick({ name, label, options, value }: { name: string; label: string; options: Record<string, string>; value?: string | null }) {
  return (
    <div><label htmlFor={`s-${name}`}>{label}</label>
      <select id={`s-${name}`} name={name} defaultValue={value ?? ''}>
        <option value="">Not known</option>
        {Object.entries(options).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
      </select></div>
  );
}
function Text({ name, label, value, number }: { name: string; label: string; value?: string | number | null; number?: boolean }) {
  return (
    <div><label htmlFor={`s-${name}`}>{label}</label>
      <input id={`s-${name}`} name={name} defaultValue={value ?? ''} {...(number ? { type: 'number', min: 0, step: 'any', inputMode: 'decimal' as const } : { maxLength: 200 })} /></div>
  );
}

/** What the sale depends on: the bill, the load, the roof, the money and who decides. */
export function SolarDetailsForm({ orgId, leadId, solar: s }: Props) {
  return (
    <ActionForm action={solarForm} className="solar-form">
      <input type="hidden" name="org_id" value={orgId} /><input type="hidden" name="lead_id" value={leadId} />
      <Text name="monthly_bill_inr" label="Monthly electricity bill (₹)" value={s?.monthly_bill_inr} number />
      <Text name="monthly_units" label="Units used a month (kWh)" value={s?.monthly_units} number />
      <Text name="sanctioned_load_kva" label="Sanctioned load (kVA)" value={s?.sanctioned_load_kva} number />
      <Pick name="connection" label="Connection" options={CONNECTION} value={s?.connection} />
      <Text name="eb_number" label="EB service number" value={s?.eb_number} />
      <Pick name="interest" label="Interest" options={INTEREST} value={s?.interest} />
      <Text name="decision_maker" label="Who decides" value={s?.decision_maker} />
      <Pick name="timeline" label="When they want it" options={TIMELINE} value={s?.timeline} />
      <Pick name="finance" label="How they will pay" options={FINANCE} value={s?.finance} />
      <Pick name="roof_owner" label="Roof" options={ROOF_OWNER} value={s?.roof_owner} />
      <Pick name="roof_type" label="Roof type" options={ROOF_TYPE} value={s?.roof_type} />
      <Text name="competitor" label="Other quotes they have" value={s?.competitor} />
      <div className="wide"><button className="btn primary">Save details</button></div>
    </ActionForm>
  );
}

/** Dated steps. A date means done; clearing it undoes the step. */
export function StepsForm({ orgId, leadId, solar, won }: Props & { won: boolean }) {
  const steps = won ? [...SALE_STEPS, ...DELIVERY_STEPS] : SALE_STEPS;
  return (
    <ActionForm action={solarForm} className="solar-form">
      <input type="hidden" name="org_id" value={orgId} /><input type="hidden" name="lead_id" value={leadId} />
      {steps.map(([k, label]) => (
        <div key={k}><label htmlFor={`s-${k}`}>{solar?.[k] ? '✓ ' : ''}{label}</label>
          <input id={`s-${k}`} name={k} type="date" defaultValue={solar?.[k] ?? ''} /></div>))}
      <div className="wide"><button className="btn">Save steps</button></div>
    </ActionForm>
  );
}
