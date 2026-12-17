'use server';
/** Form entry points for the CRM: the same actions as ./actions (which hold every check), with errors returned instead of thrown. */
import { formResult, type FormResult } from '@/lib/form-result';
import { CRM_STAGE_LABEL, isCrmStage } from '@/lib/crm-stages';
import { assignLead, changeStatus, completeFollowup, createContact, linkContact, logActivity, mergeContacts, recordCall, setDeal, setSolar } from './actions';

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });

export async function statusForm(_: FormResult, f: FormData) {
  return formResult(async () => {
    const { stage } = await changeStatus(f);
    return stage === 'won' ? 'Marked as won. Well done.' : `Status is now ${isCrmStage(stage) ? CRM_STAGE_LABEL[stage] : stage}.`;
  });
}
export async function dealForm(_: FormResult, f: FormData) { return formResult(async () => { await setDeal(f); return 'Deal saved.'; }); }
export async function callForm(_: FormResult, f: FormData) {
  return formResult(async () => {
    const { moved, followUpAt } = await recordCall(f);
    return `Call saved.${moved ? ' Status is now Contacted.' : ''}${followUpAt ? ` Call again on ${day(followUpAt)}.` : ''}`;
  });
}
export async function solarForm(_: FormResult, f: FormData) { return formResult(async () => { await setSolar(f); return 'Details saved.'; }); }
export async function assignForm(_: FormResult, f: FormData) { return formResult(async () => { await assignLead(f); return 'Lead assigned.'; }); }
export async function activityForm(_: FormResult, f: FormData) { return formResult(async () => { await logActivity(f); return 'Added to the timeline.'; }); }
export async function followupDoneForm(_: FormResult, f: FormData) { return formResult(async () => { await completeFollowup(f); return 'Done.'; }); }
export async function linkContactForm(f: FormData) { return formResult(async () => { await linkContact(f); return 'Contact linked.'; }); }
export async function createContactForm(f: FormData) { return formResult(async () => { await createContact(f); return 'Contact saved.'; }); }
export async function mergeContactsForm(f: FormData) { return formResult(async () => { await mergeContacts(f); return 'Contacts merged.'; }); }
