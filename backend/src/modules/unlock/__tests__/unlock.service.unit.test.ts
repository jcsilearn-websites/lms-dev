import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, TENANT, USER } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import {
  InvalidUnlockRuleError,
  UnlockCycleError,
  UnlockOverrideNotFoundError,
  UnlockRuleNotFoundError,
} from '../unlock.errors';
import type { UnlockRepository } from '../unlock.repository';
import { createUnlockService } from '../unlock.service';

const OFFERING = newId();
const ITEM = newId();
const REF = newId();
const ok = { visible: true, allowed: true };

function make(repo: Record<string, unknown>) {
  const audit = fakeAudit();
  const db = fakeDb();
  const service = createUnlockService({
    db,
    unlockRepo: repo as unknown as UnlockRepository,
    auditService: audit,
  });
  return { service, audit, db };
}
const dateRule = {
  targetKind: 'item' as const,
  targetId: ITEM,
  ruleKind: 'date' as const,
  unlockAt: '2030-01-01T00:00:00.000Z',
};

describe('unlock rules', () => {
  it.each([
    [{ ruleKind: 'date' as const }, ['unlockAt']],
    [{ ruleKind: 'after_complete' as const }, ['refItemId']],
    [{ ruleKind: 'min_score' as const, refItemId: REF }, ['minPercent']],
    [{ ruleKind: 'after_complete' as const, refItemId: REF, minPercent: 50 }, ['minPercent']],
    [{ ruleKind: 'after_complete' as const, refItemId: REF, unlockAt: 'x' }, ['unlockAt']],
    [{ ruleKind: 'date' as const, unlockAt: 'x', refItemId: REF }, ['refItemId']],
  ])('refuses the shape %j before any database call', async (over, paths) => {
    const { service, db } = make({});
    const err = await service
      .createRule(ctx(), OFFERING, { targetKind: 'item', targetId: ITEM, ...over })
      .catch((e) => e);
    expect(err).toBeInstanceOf(InvalidUnlockRuleError);
    expect(err.details.map((d: { path: string }) => d.path)).toEqual(paths);
    expect(db.withTenant).not.toHaveBeenCalled();
  });

  it('locks the offering BEFORE writing and audits a created rule in the same transaction', async () => {
    const calls: string[] = [];
    const { service, audit } = make({
      lockOffering: vi.fn(async () => void calls.push('lock')),
      createRule: vi.fn(async () => {
        calls.push('create');
        return { acc: ok, verdict: 'ok', row: { id: 'r' } };
      }),
    });
    await expect(service.createRule(ctx(), OFFERING, dateRule)).resolves.toEqual({ id: 'r' });
    expect(calls).toEqual(['lock', 'create']);
    expect(audit.recordIn).toHaveBeenCalledWith(
      expect.anything(),
      TENANT,
      expect.objectContaining({ action: 'unlock.rule.create', actorUserId: USER }),
    );
  });

  it.each([
    ['cycle', UnlockCycleError],
    ['self', InvalidUnlockRuleError],
    ['ref_not_assessment', InvalidUnlockRuleError],
    ['something_new', InvalidUnlockRuleError],
  ])('maps the verdict %s to an error and writes no audit row', async (verdict, error) => {
    const { service, audit } = make({
      lockOffering: vi.fn(),
      createRule: vi.fn(async () => ({ acc: ok, verdict, row: null })),
    });
    await expect(service.createRule(ctx(), OFFERING, dateRule)).rejects.toBeInstanceOf(error);
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it('answers 404 to a non-participant and 403 to a participant without the permission', async () => {
    const hidden = make({ listRules: vi.fn(async () => ({ acc: null, rows: [] })) });
    await expect(hidden.service.listRules(member(), OFFERING)).rejects.toMatchObject({
      code: 'offering_not_found',
    });
    const denied = make({
      listRules: vi.fn(async () => ({ acc: { visible: true, allowed: false }, rows: [] })),
    });
    await expect(denied.service.listRules(member(), OFFERING)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('refuses a caller with no college', async () => {
    const { service } = make({});
    await expect(service.listRules(ctx({ tenantId: null }), OFFERING)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('deleting a missing rule is 404 and is not audited; a found one is audited', async () => {
    const missing = make({ deleteRule: vi.fn(async () => ({ acc: ok, found: false })) });
    await expect(missing.service.deleteRule(ctx(), OFFERING, newId())).rejects.toBeInstanceOf(
      UnlockRuleNotFoundError,
    );
    expect(missing.audit.recordIn).not.toHaveBeenCalled();
    const found = make({ deleteRule: vi.fn(async () => ({ acc: ok, found: true })) });
    await found.service.deleteRule(ctx(), OFFERING, newId());
    expect(found.audit.recordIn).toHaveBeenCalledTimes(1);
  });
});

describe('unlock overrides', () => {
  const input = {
    participantId: newId(),
    targetKind: 'item' as const,
    targetId: ITEM,
    reason: '  transferred  ',
  };

  it('refuses a reason that is only blanks before any database call', async () => {
    const { service, db } = make({});
    await expect(
      service.grantOverride(ctx(), OFFERING, { ...input, reason: '  a  ' }),
    ).rejects.toBeInstanceOf(InvalidUnlockRuleError);
    expect(db.withTenant).not.toHaveBeenCalled();
  });

  it('audits a NEW override with the trimmed reason; an existing one adds no second row', async () => {
    const first = make({
      grantOverride: vi.fn(async () => ({ acc: ok, created: true, row: { id: 'o' } })),
    });
    await first.service.grantOverride(ctx(), OFFERING, input);
    expect(first.audit.recordIn.mock.calls[0]?.[2].metadata.reason).toBe('transferred');
    const again = make({
      grantOverride: vi.fn(async () => ({ acc: ok, created: false, row: { id: 'o' } })),
    });
    await again.service.grantOverride(ctx(), OFFERING, input);
    expect(again.audit.recordIn).not.toHaveBeenCalled();
  });

  it('refuses someone who is not a learner of the class, and revoking an unknown override', async () => {
    const { service } = make({
      grantOverride: vi.fn(async () => ({
        acc: ok,
        created: false,
        row: null,
        verdict: 'participant_not_found',
      })),
      revokeOverride: vi.fn(async () => ({ acc: ok, row: null })),
    });
    await expect(service.grantOverride(ctx(), OFFERING, input)).rejects.toBeInstanceOf(
      InvalidUnlockRuleError,
    );
    await expect(service.revokeOverride(ctx(), OFFERING, newId())).rejects.toBeInstanceOf(
      UnlockOverrideNotFoundError,
    );
  });
});
