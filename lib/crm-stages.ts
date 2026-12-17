/**
 * CRM stage order and transition mirror. Pure constants and functions, zero
 * imports — safe for server actions, pages, and unit tests.
 *
 * Transition TRUTH lives in the `crm_set_stage` RPC
 * (supabase/sql/12_crm_mutations.sql, changed by 21); this file mirrors it for friendly
 * UI gating and pre-validation. The RPC re-enforces every rule below, so a
 * drift here can only soften messages, never widen access.
 *
 * Chain: new -> contacted -> qualified -> proposal -> negotiation -> won,
 * with `lost` reachable from any non-terminal stage.
 */

export const CRM_STAGES = [
  'new',
  'contacted',
  'qualified',
  'proposal',
  'negotiation',
  'won',
  'lost',
] as const;

export type CrmStage = (typeof CRM_STAGES)[number];

export const CRM_STAGE_INDEX: Record<CrmStage, number> = {
  new: 0,
  contacted: 1,
  qualified: 2,
  proposal: 3,
  negotiation: 4,
  won: 5,
  lost: 6,
};

export const CRM_STAGE_LABEL: Record<CrmStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Interested',
  proposal: 'Quote sent',
  negotiation: 'Closing',
  won: 'Won',
  lost: 'Lost',
};

export const isCrmStage = (s: string): s is CrmStage =>
  (CRM_STAGES as readonly string[]).includes(s);

/** Mirrors `crm_stage_index(text)`: -1 for unknown stages. */
export function crmStageIndex(stage: string): number {
  return isCrmStage(stage) ? CRM_STAGE_INDEX[stage] : -1;
}

const TERMINAL: CrmStage[] = ['won', 'lost'];

/**
 * Owner/admin transition mirror (buyer rules are narrower — see below).
 * - `won` is terminal: nothing leaves it (corrections happen via repeat
 *   projects, never by moving out of `won`).
 * - `lost` reopens only to `qualified`, by owner/admin.
 * - Any other non-terminal stage may move backward or forward to any stage
 *   EXCEPT `won` — `won` is settable ONLY by `crm_convert_lead_to_project`
 *   (direct `won` writes are rejected in-RPC and never issued by actions).
 * - `lost` is reachable from any non-terminal stage.
 */
export function allowedStageTargets(from: string): CrmStage[] {
  if (!isCrmStage(from)) return [];
  if (from === 'won') return [];
  if (from === 'lost') return ['qualified'];
  return (CRM_STAGES as readonly CrmStage[]).filter((s) => s !== 'won' && s !== from);
}

/**
 * Buyer forward-only rule mirror (RPC-enforced in `crm_set_stage`):
 * the target index must be strictly greater than the current index and the
 * target must not be `won`. Lead ownership
 * (`owner_id = actor`) is enforced in-RPC alongside this; pass both ids here
 * so the UI can gate without a row fetch. Unknown stages never pass.
 */
export function buyerStageAllowed(
  current: string,
  target: string,
  ownerId: string | null | undefined,
  actorId: string,
): boolean {
  const oldIdx = crmStageIndex(current);
  const newIdx = crmStageIndex(target);
  if (oldIdx < 0 || newIdx < 0) return false;
  if (ownerId !== actorId) return false;
  if (newIdx <= oldIdx) return false;
  if (target === 'won') return false;
  return true;
}

export type StageGateContext = {
  contactId?: string | null;
  expectedValueInr?: number | null;
  expectedCloseOn?: string | null;
  ownerId?: string | null;
  lostReason?: string | null;
};

/**
 * Required-field gate mirror (RPC-enforced in `crm_set_stage`):
 * - `qualified` requires `contact_id`
 * - `proposal` requires `expected_value_inr` + `expected_close_on`
 * - `negotiation` requires `owner_id`
 * - `lost` requires a non-blank `lost_reason`
 * Returns the missing-requirement message, or null when satisfied. `won` is
 * never a valid direct target — it reports as such instead of field gates.
 */
export function stageFieldGate(target: string, ctx: StageGateContext): string | null {
  if (target === 'won') return 'direct won transition is not allowed';
  if (!isCrmStage(target)) return 'unknown stage';
  if (target === 'qualified' && !ctx.contactId) return 'qualification requires a contact';
  if (
    target === 'proposal' &&
    (ctx.expectedValueInr === null ||
      ctx.expectedValueInr === undefined ||
      !ctx.expectedCloseOn)
  ) {
    return 'proposal requires expected value and close date';
  }
  if (target === 'negotiation' && !ctx.ownerId) return 'negotiation requires an owner';
  if (target === 'lost' && (!ctx.lostReason || ctx.lostReason.trim() === '')) {
    return 'a lost reason is required';
  }
  return null;
}

/** True for stages that end active pursuit. Reopen path: lost -> qualified. */
export function isTerminalStage(stage: string): boolean {
  return isCrmStage(stage) && (TERMINAL as readonly string[]).includes(stage);
}

export type ConvertGateContext = {
  stage: string | null;
  contactId?: string | null;
  expectedValueInr?: number | null;
  expectedCloseOn?: string | null;
  ownerId?: string | null;
};

/**
 * Convert-to-project gate mirror (enforced in the `convertLeadToProject`
 * action before the 09 RPC runs, since the frozen 09 signature takes no
 * actor or stage preconditions): only a `negotiation`-stage lead with all
 * pipeline fields satisfied may convert. Returns the blocking reason, or
 * null when conversion may proceed. Pure — unit-tested, no DB.
 */
export function convertLeadGate(lead: ConvertGateContext): string | null {
  if (!lead.stage || lead.stage !== 'negotiation') {
    return 'only leads in negotiation can be converted to a project';
  }
  const missing = stageFieldGate('proposal', {
    contactId: lead.contactId,
    expectedValueInr: lead.expectedValueInr,
    expectedCloseOn: lead.expectedCloseOn,
    ownerId: lead.ownerId,
  });
  if (missing) return missing;
  if (!lead.contactId) return 'qualification requires a contact';
  if (!lead.ownerId) return 'negotiation requires an owner';
  return null;
}

/** Who is using the CRM. `manager` is an owner or admin, or someone working on their own. */
export type CrmMe = { userId: string; manager: boolean };

/**
 * The statuses this person can pick for a lead, in order. `won` is offered to managers:
 * the action behind it goes through the project conversion, never a direct write.
 * A lead nobody has started (`ownerId` undefined) will belong to whoever starts it.
 */
export function statusChoices(stage: string, ownerId: string | null | undefined, me: CrmMe): CrmStage[] {
  const owner = ownerId === undefined ? me.userId : ownerId;
  const open = isCrmStage(stage) && !isTerminalStage(stage);
  const list = allowedStageTargets(stage).filter((s) => me.manager || buyerStageAllowed(stage, s, owner, me.userId));
  return me.manager && open ? [...list.filter((s) => s !== 'lost'), 'won', 'lost'] : list;
}

export type StatusNeed = 'contact' | 'deal' | 'reason';
/** What the status form still has to ask for. Mirrors stageFieldGate and convertLeadGate. */
export function statusNeeds(target: string, lead: { hasContact: boolean; hasDeal: boolean }): StatusNeed[] {
  if (target === 'lost') return ['reason'];
  const out: StatusNeed[] = [];
  if ((target === 'qualified' || target === 'won') && !lead.hasContact) out.push('contact');
  if ((target === 'proposal' || target === 'won') && !lead.hasDeal) out.push('deal');
  return out;
}

/** Stage names inside history entries written by the database ("Stage set to qualified"). */
export const stageNote = (body: string) =>
  body.replace(/^Stage set to (\w+)$/, (all, s: string) => (isCrmStage(s) ? `Status changed to ${CRM_STAGE_LABEL[s]}` : all));
