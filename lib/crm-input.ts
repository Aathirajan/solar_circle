/**
 * CRM input parsers - pure wrt auth: FormData in, validated params out.
 * Split out of `app/crm/actions.ts` because Next.js requires `use server`
 * modules to export only async functions. No server imports here.
 *
 * They read ONLY whitelisted fields - there is no actor field, and any
 * `actor*`/`user_id` entry smuggled into FormData is ignored because
 * the actor id comes exclusively from `getViewer().userId`.
 */
import { isUuid, isPositiveInt, isEmail } from './authz-pure';
import { isCrmStage } from './crm-stages';
import { CALL_OUTCOME, DATE_FIELDS, ENUM_FIELDS, INTEREST, NUMBER_FIELDS, TEXT_FIELDS } from './crm-solar';

const s = (f: FormData, k: string): string => String(f.get(k) ?? '').trim();
const optUuid = (raw: string): string | null => {
  if (!raw) return null;
  if (!isUuid(raw)) throw new Error('unknown organization');
  return raw;
};
const reqUuid = (f: FormData, k: string, label = 'unknown organization'): string => {
  const v = s(f, k);
  if (!isUuid(v)) throw new Error(label);
  return v;
};
const optNum = (raw: string): number | null => {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error('estimate must be non-negative');
  return n;
};

const ACTIVITY_TYPES = ['note', 'call', 'visit', 'whatsapp', 'stage_change', 'followup'] as const;
const ARCHIVE_KINDS = ['lead', 'contact', 'opportunity'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const optDate = (raw: string): string | null => {
  if (!raw) return null;
  if (!DATE_RE.test(raw) || Number.isNaN(Date.parse(raw))) throw new Error('invalid date');
  return raw;
};

/* ------------------------------------------------------------------ */
/* Input parsers (pure wrt auth: FormData in, validated params out).   */
/* They read ONLY whitelisted fields - there is no actor field, and any */
/* `actor*`/`user_id` entry smuggled into FormData is ignored because   */
/* the actor id comes exclusively from `getViewer().userId`.           */
/* ------------------------------------------------------------------ */

export type SaveOpportunityInput = {
  orgId: string; facilityLeadId: number; assignedTo: string | null;
  estKwp: number | null; estValueInr: number | null;
};
export function parseSaveOpportunityInput(f: FormData): SaveOpportunityInput {
  const orgId = reqUuid(f, 'org_id');
  const rawFacility = s(f, 'facility_lead_id');
  const facilityLeadId = Number(rawFacility);
  if (!rawFacility || !Number.isSafeInteger(facilityLeadId) || !isPositiveInt(facilityLeadId)) {
    throw new Error('facility lead is required');
  }
  const assignedTo = optUuid(s(f, 'assigned_to'));
  const estKwp = optNum(s(f, 'est_kwp'));
  if (estKwp !== null && estKwp <= 0) throw new Error('estimate must be positive');
  const estValueInr = optNum(s(f, 'est_value_inr'));
  if (estValueInr !== null && estValueInr < 0) throw new Error('estimate must be non-negative');
  return { orgId, facilityLeadId, assignedTo, estKwp, estValueInr };
}

export type SetLeadStageInput = { orgId: string; leadId: string; stage: string; lostReason: string | null };
export function parseSetLeadStageInput(f: FormData): SetLeadStageInput {
  const orgId = reqUuid(f, 'org_id');
  const leadId = reqUuid(f, 'lead_id', 'lead not found');
  const stage = s(f, 'stage');
  if (!isCrmStage(stage)) throw new Error('unknown stage');
  if (stage === 'won') throw new Error('direct won transition is not allowed');
  const lostReason = s(f, 'lost_reason').slice(0, 2000) || null;
  if (stage === 'lost' && !lostReason) throw new Error('a lost reason is required');
  return { orgId, leadId, stage, lostReason };
}

export type AssignLeadInput = { orgId: string; leadId: string; ownerId: string };
export function parseAssignLeadInput(f: FormData): AssignLeadInput {
  return {
    orgId: reqUuid(f, 'org_id'),
    leadId: reqUuid(f, 'lead_id', 'lead not found'),
    ownerId: reqUuid(f, 'owner_id', 'assignee is not a member of this organization'),
  };
}

export type LogActivityInput = {
  orgId: string; leadId: string | null; opportunityId: string | null;
  type: string; body: string; dueAt: string | null; occurredAt: string | null;
};
export function parseLogActivityInput(f: FormData): LogActivityInput {
  const orgId = reqUuid(f, 'org_id');
  const leadId = optUuid(s(f, 'lead_id'));
  const opportunityId = optUuid(s(f, 'opportunity_id'));
  if (Number(!!leadId) + Number(!!opportunityId) !== 1) {
    throw new Error('exactly one parent (lead or opportunity) is required');
  }
  const type = s(f, 'type') || 'note';
  if (!(ACTIVITY_TYPES as readonly string[]).includes(type)) throw new Error('unknown activity type');
  const body = s(f, 'body').slice(0, 4000);
  if (!body) throw new Error('activity body is required');
  const dueAt = s(f, 'due_at') || null;
  if (type === 'followup' && !dueAt) throw new Error('follow-ups require a due date');
  const occurredAt = s(f, 'occurred_at') || null;
  return { orgId, leadId, opportunityId, type, body, dueAt, occurredAt };
}

export type LinkContactInput = { orgId: string; leadId: string; contactId: string };
export function parseLinkContactInput(f: FormData): LinkContactInput {
  return {
    orgId: reqUuid(f, 'org_id'),
    leadId: reqUuid(f, 'lead_id', 'lead not found'),
    contactId: reqUuid(f, 'contact_id', 'contact not found in this organization'),
  };
}

export type CreateContactInput = {
  orgId: string; displayName: string; phone: string | null; email: string | null;
  companyName: string | null; source: string;
};
export function parseCreateContactInput(f: FormData): CreateContactInput {
  const orgId = reqUuid(f, 'org_id');
  const displayName = s(f, 'display_name').slice(0, 200);
  if (!displayName) throw new Error('org, actor and display name are required');
  const phone = s(f, 'phone').slice(0, 50) || null;
  const emailRaw = s(f, 'email').slice(0, 254) || null;
  if (emailRaw && !isEmail(emailRaw)) throw new Error('contact email is invalid');
  const companyName = s(f, 'company_name').slice(0, 200) || null;
  const source = s(f, 'source').slice(0, 50) || 'manual';
  return { orgId, displayName, phone, email: emailRaw, companyName, source };
}

export type ArchiveRecordInput = { orgId: string; kind: string; recordId: string };
export function parseArchiveRecordInput(f: FormData): ArchiveRecordInput {
  const orgId = reqUuid(f, 'org_id');
  const kind = s(f, 'kind');
  if (!(ARCHIVE_KINDS as readonly string[]).includes(kind)) throw new Error('unknown record kind');
  const recordId = reqUuid(f, 'record_id', 'record belongs to a different organization');
  return { orgId, kind, recordId };
}

export type ConvertLeadToProjectInput = {
  orgId: string; leadId: string; idempotencyKey: string; confirmRepeat: boolean;
  estKwp: number | null; estValueInr: number | null; expectedCloseOn: string | null;
};
export function parseConvertLeadToProjectInput(f: FormData): ConvertLeadToProjectInput {
  const orgId = reqUuid(f, 'org_id');
  const leadId = reqUuid(f, 'lead_id', 'lead not found');
  const idempotencyKey = s(f, 'idempotency_key').slice(0, 200);
  if (!idempotencyKey) throw new Error('idempotency key is required');
  const confirmRepeat = ['true', '1', 'on'].includes(s(f, 'confirm_repeat').toLowerCase());
  const estKwp = optNum(s(f, 'est_kwp'));
  if (estKwp !== null && estKwp <= 0) throw new Error('estimate must be positive');
  const estValueInr = optNum(s(f, 'est_value_inr'));
  if (estValueInr !== null && estValueInr < 0) throw new Error('estimate must be non-negative');
  const expectedCloseOn = s(f, 'expected_close_on') || null;
  if (expectedCloseOn && (!DATE_RE.test(expectedCloseOn) || Number.isNaN(Date.parse(expectedCloseOn)))) {
    throw new Error('expected close date is invalid');
  }
  return { orgId, leadId, idempotencyKey, confirmRepeat, estKwp, estValueInr, expectedCloseOn };
}

export type MergeContactsInput = { orgId: string; survivorId: string; duplicateId: string };
export function parseMergeContactsInput(f: FormData): MergeContactsInput {
  const orgId = reqUuid(f, 'org_id');
  const survivorId = reqUuid(f, 'survivor_id', 'surviving contact not found in this organization');
  const duplicateId = reqUuid(f, 'duplicate_id', 'duplicate contact not found in this organization');
  if (survivorId === duplicateId) throw new Error('cannot merge a contact into itself');
  return { orgId, survivorId, duplicateId };
}

export function parseSetDealInput(f: FormData): { orgId: string; leadId: string; valueInr: number | null; closeOn: string | null } {
  const valueInr = optNum(s(f, 'expected_value_inr').replace(/[,\s₹]/g, ''));
  if (valueInr !== null && valueInr < 0) throw new Error('estimate must be non-negative');
  const closeOn = s(f, 'expected_close_on') || null;
  if (closeOn && (!DATE_RE.test(closeOn) || Number.isNaN(Date.parse(closeOn)))) throw new Error('required close date is invalid');
  return { orgId: reqUuid(f, 'org_id'), leadId: reqUuid(f, 'lead_id', 'lead not found'), valueInr, closeOn };
}

export function parseCompleteActivityInput(f: FormData): { orgId: string; activityId: string } {
  return { orgId: reqUuid(f, 'org_id'), activityId: reqUuid(f, 'activity_id', 'required follow-up is missing') };
}

export type LogCallInput = { orgId: string; leadId: string; outcome: string; interest: string | null; note: string; followUpAt: string | null };
export function parseLogCallInput(f: FormData): LogCallInput {
  const outcome = s(f, 'outcome');
  if (!Object.hasOwn(CALL_OUTCOME, outcome)) throw new Error('required: choose how the call went');
  const interest = s(f, 'interest') || null;
  if (interest && !Object.hasOwn(INTEREST, interest)) throw new Error('invalid interest');
  return { orgId: reqUuid(f, 'org_id'), leadId: reqUuid(f, 'lead_id', 'lead not found'), outcome, interest, note: s(f, 'note').slice(0, 4000), followUpAt: optDate(s(f, 'follow_up_on')) };
}

/** Only the fields the form contained are returned; a field left blank clears what was saved. */
export function parseSetSolarInput(f: FormData): { orgId: string; leadId: string; fields: Record<string, string | number | null> } {
  const fields: Record<string, string | number | null> = {};
  for (const [k, allowed] of Object.entries(ENUM_FIELDS)) if (f.has(k)) {
    const v = s(f, k) || null;
    if (v && !Object.hasOwn(allowed, v)) throw new Error(`invalid ${k.replace(/_/g, ' ')}`);
    fields[k] = v;
  }
  for (const k of NUMBER_FIELDS) if (f.has(k)) {
    const v = optNum(s(f, k).replace(/[,\s₹]/g, ''));
    if (v !== null && (v < 0 || v > 1e10 || (k === 'sanctioned_load_kva' && v === 0))) throw new Error('invalid number: check the bill, units and load');
    fields[k] = v;
  }
  for (const k of TEXT_FIELDS) if (f.has(k)) fields[k] = s(f, k).slice(0, 200) || null;
  for (const k of DATE_FIELDS) if (f.has(k)) fields[k] = optDate(s(f, k));
  if (Object.keys(fields).length === 0) throw new Error('required details are missing');
  return { orgId: reqUuid(f, 'org_id'), leadId: reqUuid(f, 'lead_id', 'lead not found'), fields };
}

/** Which lead a call or status form is about: a CRM lead, or a pincode lead not started yet. */
export function parseWorkTarget(f: FormData): { leadId: string } | { facilityLeadId: number } {
  if (s(f, 'lead_id')) return { leadId: reqUuid(f, 'lead_id', 'lead not found, reload the page') };
  const facilityLeadId = Number(s(f, 'facility_lead_id'));
  if (!s(f, 'facility_lead_id') || !isPositiveInt(facilityLeadId)) throw new Error('lead not found, reload the page');
  return { facilityLeadId };
}

export type ChangeStatusInput = { stage: string; lostReason: string | null;
  contact: { name: string; phone: string | null; email: string | null } | null; deal: { valueInr: number; closeOn: string } | null };
/** The new status, with whatever the form was asked to collect for it. Null parts were not filled in. */
export function parseChangeStatusInput(f: FormData): ChangeStatusInput {
  const stage = s(f, 'stage');
  if (!isCrmStage(stage)) throw new Error('required: choose a status');
  const lostReason = s(f, 'lost_reason').slice(0, 2000) || null;
  if (stage === 'lost' && !lostReason) throw new Error('required: why the lead was lost');
  const name = s(f, 'contact_name').slice(0, 200), phone = s(f, 'contact_phone').slice(0, 50) || null, email = s(f, 'contact_email').slice(0, 254) || null;
  if (email && !isEmail(email)) throw new Error('contact email is invalid');
  const valueInr = optNum(s(f, 'expected_value_inr').replace(/[,\s₹]/g, '')), closeOn = optDate(s(f, 'expected_close_on'));
  if (valueInr !== null && valueInr <= 0) throw new Error('required: an expected value above zero');
  return { stage, lostReason, contact: name && (phone || email) ? { name, phone, email } : null, deal: valueInr !== null && closeOn ? { valueInr, closeOn } : null };
}
