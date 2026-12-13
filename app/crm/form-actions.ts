'use server';
/** Form entry points for the CRM: the same actions as ./actions (which hold every check), with errors returned instead of thrown. */
import { formResult, type FormResult } from '@/lib/form-result';
import { assignLead, completeFollowup, convertLeadToProject, convertOpportunity, createContact, linkContact, logActivity, logCall, mergeContacts, setDeal, setLeadStage, setSolar } from './actions';

export async function stageForm(_: FormResult, f: FormData) { return formResult(async () => { await setLeadStage(f); return 'Stage updated.'; }); }
export async function dealForm(_: FormResult, f: FormData) { return formResult(async () => { await setDeal(f); return 'Deal saved.'; }); }
export async function callForm(_: FormResult, f: FormData) { return formResult(async () => ((await logCall(f)).moved ? 'Call saved. The lead is now Contacted.' : 'Call saved.')); }
export async function solarForm(_: FormResult, f: FormData) { return formResult(async () => { await setSolar(f); return 'Details saved.'; }); }
export async function assignForm(_: FormResult, f: FormData) { return formResult(async () => { await assignLead(f); return 'Lead assigned.'; }); }
export async function activityForm(_: FormResult, f: FormData) { return formResult(async () => { await logActivity(f); return 'Added to the timeline.'; }); }
export async function followupDoneForm(_: FormResult, f: FormData) { return formResult(async () => { await completeFollowup(f); return 'Done.'; }); }
export async function startLeadForm(_: FormResult, f: FormData) { return formResult(async () => { await convertOpportunity(f); return 'Lead started.'; }); }
export async function linkContactForm(f: FormData) { return formResult(async () => { await linkContact(f); return 'Contact linked.'; }); }
export async function createContactForm(f: FormData) { return formResult(async () => { await createContact(f); return 'Contact saved.'; }); }
export async function mergeContactsForm(f: FormData) { return formResult(async () => { await mergeContacts(f); return 'Contacts merged.'; }); }
export async function convertLeadForm(f: FormData) {
  return formResult(async () => ((await convertLeadToProject(f)).created ? 'Won. The project has been created.' : 'This lead already became a project, so nothing was added twice.'));
}
