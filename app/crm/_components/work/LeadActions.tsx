'use client';
import Link from 'next/link';
import { useState } from 'react';
import BrandIcon from '@/components/BrandIcon';
import { CRM_STAGE_LABEL, statusChoices, type CrmMe } from '@/lib/crm-stages';
import { useSettle } from '@/lib/use-settle';
import { canWork, type WorkLead } from '@/lib/work-leads-pure';
import CallSheet, { PhoneList } from './CallSheet';
import StatusSheet from './StatusSheet';

export type ActLead = Pick<WorkLead, 'leadId' | 'facilityId' | 'name' | 'stage' | 'ownerId' | 'hasContact' | 'hasDeal' | 'interest' | 'due'>;
/** Same shape as lib/lead-phones, which is server only. */
export type ActPhone = { show: string; href: string; from: string; person: string | null; whatsapp: string | null; keep: boolean };

/** Call and Status for one lead: the same two controls wherever a lead is shown. */
export default function LeadActions({ lead, phones, me, href, page, statusOnly }: {
  lead: ActLead; phones: ActPhone[]; me: CrmMe; href?: string | null; page?: boolean; statusOnly?: boolean;
}) {
  const [open, setOpen] = useState<'call' | 'status' | null>(null);
  const settle = useSettle();
  const mayWork = canWork(lead, me);
  const choices = mayWork ? statusChoices(lead.stage, lead.ownerId, me) : [];
  const call = () => setOpen('call');
  const status = choices.length > 0
    ? <button type="button" className={`btn status-btn st-${lead.stage}`} onClick={() => setOpen('status')} aria-label={`${lead.name}: status ${CRM_STAGE_LABEL[lead.stage]}, change`}>{CRM_STAGE_LABEL[lead.stage]}</button>
    : <span className={`badge status-tag st-${lead.stage}`}>{CRM_STAGE_LABEL[lead.stage]}</span>;
  return (<>
    <div className={page ? 'acts workbar' : 'acts'}>
      {!statusOnly && mayWork && (phones[0]
        ? <a className="btn primary" href={phones[0].href} onClick={call} aria-label={`Call ${lead.name}, ${phones[0].show}`}><BrandIcon name="phone" size={16} />Call</a>
        : page ? <button type="button" className="btn primary" onClick={call}><BrandIcon name="phone" size={16} />Record a call</button>
          : href && <Link className="btn" href={href}>Find number</Link>)}
      {status}
    </div>
    {page && (phones.length > 0 ? <PhoneList phones={phones} onCall={mayWork ? call : undefined} /> : <p className="note">No phone number on record yet.</p>)}
    {open === 'call' && <CallSheet lead={lead} phones={phones} onClose={() => setOpen(null)} onSaved={settle} />}
    {open === 'status' && <StatusSheet lead={lead} phones={phones} choices={choices} onClose={() => setOpen(null)} onSaved={settle} />}
  </>);
}
