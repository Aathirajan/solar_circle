import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../lib/viewer', () => ({ getViewer: vi.fn() }));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));
vi.mock('../../lib/supabase/server', () => ({ authClient: vi.fn() }));
vi.mock('../../lib/lead-access', () => ({ requireLeadAccess: vi.fn(async () => ({})) }));
vi.mock('../../lib/workspace', () => ({ crmViewer: vi.fn() }));

import { revalidatePath } from 'next/cache';
import { getViewer } from '../../lib/viewer';
import { db } from '../../lib/supabase/admin';
import { authClient } from '../../lib/supabase/server';
import { requireLeadAccess } from '../../lib/lead-access';
import { crmViewer } from '../../lib/workspace';
import {
  assignLead,
  convertLeadToProject,
  logActivity,
  saveLead,
  saveOpportunity,
  setLeadStage,
} from '../../app/crm/actions';
import { parseSaveOpportunityInput } from '../crm-input';

const ORG = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const SESSION = '11111111-1111-1111-1111-111111111111';
const STRANGER = '22222222-2222-2222-2222-222222222222';
const LEAD = '33333333-3333-3333-3333-333333333333';

type DbOpts = {
  memberRole?: string | null;
  /** org the mocked membership row belongs to; requests for other orgs see no row */
  memberOrgId?: string;
  rpcData?: unknown;
  rpcError?: string | null;
  leadOwner?: string | null;
  leadReadError?: string | null;
  leadRow?: Record<string, unknown> | null;
};

function stubDb(opts: DbOpts) {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const table = (name: string) => {
    const builder: Record<string, (...a: unknown[]) => unknown> = {};
    const eqArgs: unknown[][] = [];
    const chain = (..._a: unknown[]) => builder;
    builder.select = chain;
    builder.eq = (...a: unknown[]) => {
      eqArgs.push(a);
      return builder;
    };
    builder.is = chain;
    builder.order = chain;
    builder.limit = chain;
    const eqOrg = () => eqArgs.find((a) => a[0] === 'org_id')?.[1] as string | undefined;
    builder.insert = (async () => ({ error: null })) as (...a: unknown[]) => unknown;
    builder.maybeSingle = (async () => {
      if (name === 'members') {
        const home = opts.memberOrgId ?? ORG;
        if (opts.memberRole && eqOrg() !== home) return { data: null, error: null };
        return { data: opts.memberRole ? { role: opts.memberRole } : null, error: null };
      }
      if (name === 'crm_leads') {
        if (opts.leadReadError) return { data: null, error: { message: opts.leadReadError } };
        if (opts.leadRow !== undefined) return { data: opts.leadRow, error: null };
        return { data: opts.leadOwner ? { owner_id: opts.leadOwner } : null, error: null };
      }
      return { data: null, error: null };
    }) as (...a: unknown[]) => unknown;
    return builder;
  };
  const rpc = vi.fn(async (fn: string, params: Record<string, unknown>) => {
    rpcCalls.push({ fn, params });
    if (opts.rpcError) return { data: null, error: { message: opts.rpcError } };
    return { data: opts.rpcData ?? {}, error: null };
  });
  vi.mocked(db).mockReturnValue({ from: table, rpc } as never);
  vi.mocked(authClient).mockResolvedValue({ from: table } as never);
  return { rpcCalls, rpc };
}

function sessionViewer() {
  vi.mocked(getViewer).mockResolvedValue({
    userId: SESSION,
    email: 'owner@example.in',
    isAdmin: false,
    orgId: ORG,
    orgName: 'Org',
    pincodes: new Set<string>(),
  });
}

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionViewer();
});

describe('session-id passthrough (actor EXCLUSIVELY from getViewer)', () => {
  it('passes the session id as p_actor_user_id, ignoring poisoned FormData actor fields', async () => {
    const { rpcCalls } = stubDb({ memberRole: 'owner', rpcData: { opportunity_id: 'o1', created: true } });
    const res = await saveOpportunity(
      fd({
        org_id: ORG,
        facility_lead_id: '42',
        assigned_to: SESSION,
        actor_user_id: STRANGER,
        actor: STRANGER,
        user_id: STRANGER,
        p_actor_user_id: STRANGER,
      }),
    );
    expect(res.ok).toBe(true);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('crm_save_opportunity');
    expect(rpcCalls[0].params.p_actor_user_id).toBe(SESSION);
    expect(rpcCalls[0].params.p_actor_user_id).not.toBe(STRANGER);
    expect(revalidatePath).toHaveBeenCalledWith('/crm');
  });

  it('passes the session id on buyer-owned stage moves', async () => {
    const { rpcCalls } = stubDb({
      memberRole: 'buyer',
      leadOwner: SESSION,
      rpcData: { lead_id: LEAD, stage: 'contacted' },
    });
    const res = await setLeadStage(fd({ org_id: ORG, lead_id: LEAD, stage: 'contacted' }));
    expect(res.ok).toBe(true);
    expect(rpcCalls[0].params.p_actor_user_id).toBe(SESSION);
  });

  it('input parsers expose no actor field to smuggle', () => {
    const parsed = parseSaveOpportunityInput(
      fd({ org_id: ORG, facility_lead_id: '7', actor_user_id: STRANGER, p_actor_user_id: STRANGER }),
    );
    expect(parsed).not.toHaveProperty('actorId');
    expect(parsed).not.toHaveProperty('actor');
    expect(JSON.stringify(parsed)).not.toContain(STRANGER);
  });
});

describe('fail closed without a session', () => {
  it('throws before any RPC call when signed out', async () => {
    vi.mocked(getViewer).mockResolvedValue({
      userId: null,
      email: null,
      isAdmin: false,
      orgId: null,
      orgName: null,
      pincodes: new Set<string>(),
    });
    const { rpc } = stubDb({ memberRole: 'owner' });
    await expect(saveOpportunity(fd({ org_id: ORG, facility_lead_id: '42' }))).rejects.toThrow(
      'sign in first',
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('throws a generic error (no DB internals) when the RPC is absent', async () => {
    const { rpc } = stubDb({ memberRole: 'owner', rpcError: 'function public.crm_save_opportunity() does not exist' });
    await expect(saveOpportunity(fd({ org_id: ORG, facility_lead_id: '42' }))).rejects.toThrow(
      'Request failed. Try again later.',
    );
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('role gates live in the action layer', () => {
  it('buyers can never assign leads', async () => {
    const { rpc } = stubDb({ memberRole: 'buyer' });
    await expect(
      assignLead(fd({ org_id: ORG, lead_id: LEAD, owner_id: SESSION })),
    ).rejects.toThrow('not a member of this organization');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('buyers cannot convert leads to projects', async () => {
    const { rpc } = stubDb({ memberRole: 'buyer' });
    await expect(
      convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD, idempotency_key: 'k1' })),
    ).rejects.toThrow('not a member of this organization');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('buyers cannot move foreign leads', async () => {
    const { rpc } = stubDb({ memberRole: 'buyer', leadOwner: STRANGER });
    await expect(setLeadStage(fd({ org_id: ORG, lead_id: LEAD, stage: 'contacted' }))).rejects.toThrow(
      'assigned leads',
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('buyers cannot set lost', async () => {
    const { rpc } = stubDb({ memberRole: 'buyer', leadOwner: SESSION });
    await expect(
      setLeadStage(fd({ org_id: ORG, lead_id: LEAD, stage: 'lost', lost_reason: 'no budget' })),
    ).rejects.toThrow('only owners or admins set lost');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('buyers cannot self-assign opportunities to someone else', async () => {
    const { rpc } = stubDb({ memberRole: 'buyer' });
    await expect(
      saveOpportunity(fd({ org_id: ORG, facility_lead_id: '42', assigned_to: STRANGER })),
    ).rejects.toThrow('assigned to themselves');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('non-members are rejected before any RPC call', async () => {
    const { rpc } = stubDb({ memberRole: null });
    await expect(
      assignLead(fd({ org_id: ORG, lead_id: LEAD, owner_id: SESSION })),
    ).rejects.toThrow('not a member of this organization');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('cross-org requests are rejected before any RPC call', async () => {
    const { rpc } = stubDb({ memberRole: 'owner' });
    await expect(
      assignLead(fd({ org_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', lead_id: LEAD, owner_id: SESSION })),
    ).rejects.toThrow('not a member of this organization');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('other actions fail closed without a session', async () => {
    vi.mocked(getViewer).mockResolvedValue({
      userId: null, email: null, isAdmin: false, orgId: null, orgName: null, pincodes: new Set<string>(),
    });
    const { rpc } = stubDb({ memberRole: 'owner' });
    await expect(logActivity(fd({ org_id: ORG, lead_id: LEAD, type: 'note', body: 'hi' }))).rejects.toThrow('sign in first');
    await expect(convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD, idempotency_key: 'k1' }))).rejects.toThrow('sign in first');
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('convert gate (negotiation + fields required before won)', () => {
  const readyLead = {
    stage: 'negotiation', contact_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    expected_value_inr: 9000000, expected_close_on: '2026-09-30', owner_id: SESSION,
  };

  it('blocks conversion below negotiation', async () => {
    const { rpc } = stubDb({
      memberRole: 'owner',
      leadRow: { ...readyLead, stage: 'contacted' },
      rpcData: { project_id: 'p1', created: true },
    });
    await expect(
      convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD, idempotency_key: 'k1' })),
    ).rejects.toThrow('only leads in negotiation can be converted');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('blocks conversion when contact, value, date, or owner is missing', async () => {
    const { rpc } = stubDb({
      memberRole: 'owner',
      leadRow: { ...readyLead, contact_id: null },
      rpcData: { project_id: 'p1', created: true },
    });
    await expect(
      convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD, idempotency_key: 'k1' })),
    ).rejects.toThrow('qualification requires a contact');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('requires an explicit idempotency key', async () => {
    const { rpc } = stubDb({ memberRole: 'owner', leadRow: { ...readyLead } });
    await expect(convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD }))).rejects.toThrow(
      'idempotency key is required',
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('lets a qualified negotiation-stage lead through to the RPC', async () => {
    const { rpcCalls } = stubDb({
      memberRole: 'owner',
      leadRow: { ...readyLead },
      rpcData: { project_id: 'p1', created: true },
    });
    const res = await convertLeadToProject(fd({ org_id: ORG, lead_id: LEAD, idempotency_key: 'k1' }));
    expect(res.ok).toBe(true);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('crm_convert_lead_to_project');
  });
});

describe('stage parser gates (no DB involved)', () => {
  it('rejects direct won transitions', async () => {
    const { rpc } = stubDb({ memberRole: 'owner' });
    await expect(setLeadStage(fd({ org_id: ORG, lead_id: LEAD, stage: 'won' }))).rejects.toThrow(
      'direct won transition is not allowed',
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects lost without a reason', async () => {
    const { rpc } = stubDb({ memberRole: 'owner', leadOwner: SESSION });
    await expect(setLeadStage(fd({ org_id: ORG, lead_id: LEAD, stage: 'lost' }))).rejects.toThrow(
      'a lost reason is required',
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('saving needs a seat on the lead, and a workspace rather than a company', () => {
  it('refuses a lead the viewer may not see, before any RPC', async () => {
    const { rpc } = stubDb({ memberRole: 'owner' });
    vi.mocked(requireLeadAccess).mockRejectedValueOnce(new Error('not subscribed to this pincode'));
    await expect(saveOpportunity(fd({ org_id: ORG, facility_lead_id: '42' }))).rejects.toThrow('not subscribed');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saveLead files the lead in the personal workspace, assigned to the caller', async () => {
    const { rpcCalls } = stubDb({ memberRole: 'owner', rpcData: { opportunity_id: 'o1', created: true } });
    vi.mocked(crmViewer).mockResolvedValue({
      userId: SESSION, email: 'solo@example.in', isAdmin: false, orgId: ORG, orgName: null, personal: true, pincodes: new Set<string>(),
    });
    expect(await saveLead(42)).toEqual({ ok: true, created: true });
    expect(rpcCalls[0].params).toMatchObject({ p_org_id: ORG, p_facility_lead_id: 42, p_assigned_to: SESSION });
  });

  it('saveLead reports failures as values, so the browser can show them', async () => {
    vi.mocked(crmViewer).mockResolvedValue({
      userId: null, email: null, isAdmin: false, orgId: null, orgName: null, pincodes: new Set<string>(),
    });
    expect(await saveLead(42)).toEqual({ ok: false, error: 'sign in first' });
  });
});
