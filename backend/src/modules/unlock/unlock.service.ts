import { can, type Permission, participationsGranting } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import type { AuditService } from '../audit';
import { type AccessSpec, assertAccess } from '../courses';
import {
  InvalidUnlockRuleError,
  UnlockCycleError,
  UnlockOverrideNotFoundError,
  UnlockRuleNotFoundError,
} from './unlock.errors';
import type { UnlockRepository } from './unlock.repository';

const MESSAGES: Record<string, string> = {
  target_not_found: 'the module or item is not in this offering',
  ref_not_found: 'the prerequisite item is not in this offering',
  ref_not_assessment: 'a score rule needs an assessment',
  self: 'content cannot wait for itself',
  participant_not_found: 'not an active learner of this offering',
  expired: 'give a time in the future',
};

export function createUnlockService(deps: {
  db: Pick<Database, 'withTenant'>;
  unlockRepo: UnlockRepository;
  auditService: Pick<AuditService, 'recordIn'>;
}) {
  const { db, unlockRepo: repo, auditService: audit } = deps;

  function spec(ctx: RequestContext, offeringId: string, permission: Permission): AccessSpec {
    if (!ctx.tenantId) throw new ForbiddenError();
    return {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      offeringId,
      viewAll: can(ctx, 'course.read'),
      accountAllowed: can(ctx, permission),
      allowedBy: participationsGranting(permission),
    };
  }

  return {
    async listRules(ctx: RequestContext, offeringId: string) {
      const a = spec(ctx, offeringId, 'participant.read');
      const r = await db.withTenant(a.tenantId, (tx) => repo.listRules(tx, a));
      assertAccess(r.acc);
      return { items: r.rows };
    },

    async createRule(
      ctx: RequestContext,
      offeringId: string,
      input: {
        targetKind: 'module' | 'item';
        targetId: string;
        ruleKind: 'after_complete' | 'min_score' | 'date';
        refItemId?: string | undefined;
        minPercent?: number | undefined;
        unlockAt?: string | undefined;
      },
    ) {
      const a = spec(ctx, offeringId, 'course.edit');
      const shape: { path: string; message: string }[] = [];
      if (input.ruleKind === 'date' && !input.unlockAt)
        shape.push({ path: 'unlockAt', message: 'give the date' });
      if (input.ruleKind !== 'date' && !input.refItemId)
        shape.push({ path: 'refItemId', message: 'give the item' });
      if (input.ruleKind === 'min_score' && input.minPercent === undefined)
        shape.push({ path: 'minPercent', message: 'give the minimum percentage' });
      if (input.ruleKind !== 'min_score' && input.minPercent !== undefined)
        shape.push({ path: 'minPercent', message: 'only a score rule has a percentage' });
      if (input.ruleKind !== 'date' && input.unlockAt)
        shape.push({ path: 'unlockAt', message: 'only a date rule has a date' });
      if (input.ruleKind === 'date' && input.refItemId)
        shape.push({ path: 'refItemId', message: 'a date rule names no item' });
      if (shape.length > 0) throw new InvalidUnlockRuleError(shape);
      const id = newId();
      const r = await db.withTenant(a.tenantId, async (tx) => {
        await repo.lockOffering(tx, offeringId);
        const w = await repo.createRule(tx, a, {
          id,
          targetKind: input.targetKind,
          targetId: input.targetId,
          ruleKind: input.ruleKind,
          refItemId: input.refItemId ?? null,
          minPercent: input.minPercent ?? null,
          unlockAt: input.unlockAt ?? null,
          userId: ctx.userId,
        });
        if (w.row)
          await audit.recordIn(tx, a.tenantId, {
            actorUserId: ctx.userId,
            action: 'unlock.rule.create',
            targetType: 'unlock_rule',
            targetId: id,
            metadata: {
              offeringId,
              targetKind: input.targetKind,
              targetId: input.targetId,
              ruleKind: input.ruleKind,
            },
          });
        return w;
      });
      assertAccess(r.acc);
      if (r.verdict === 'cycle') throw new UnlockCycleError();
      if (!r.row)
        throw new InvalidUnlockRuleError([
          { path: 'targetId', message: MESSAGES[r.verdict] ?? 'not valid' },
        ]);
      return r.row;
    },

    async deleteRule(ctx: RequestContext, offeringId: string, ruleId: string): Promise<void> {
      const a = spec(ctx, offeringId, 'course.edit');
      const r = await db.withTenant(a.tenantId, async (tx) => {
        const d = await repo.deleteRule(tx, a, ruleId);
        if (d.found)
          await audit.recordIn(tx, a.tenantId, {
            actorUserId: ctx.userId,
            action: 'unlock.rule.delete',
            targetType: 'unlock_rule',
            targetId: ruleId,
            metadata: { offeringId },
          });
        return d;
      });
      assertAccess(r.acc);
      if (!r.found) throw new UnlockRuleNotFoundError();
    },

    async listOverrides(ctx: RequestContext, offeringId: string) {
      const a = spec(ctx, offeringId, 'unlock.override');
      const r = await db.withTenant(a.tenantId, (tx) => repo.listOverrides(tx, a));
      assertAccess(r.acc);
      return { items: r.rows };
    },

    async grantOverride(
      ctx: RequestContext,
      offeringId: string,
      input: {
        participantId: string;
        targetKind: 'module' | 'item';
        targetId: string;
        reason: string;
        expiresAt?: string | undefined;
      },
    ) {
      const a = spec(ctx, offeringId, 'unlock.override');
      const id = newId();
      const reason = input.reason.trim();
      if (reason.length < 3)
        throw new InvalidUnlockRuleError([{ path: 'reason', message: 'give a reason' }]);
      const r = await db.withTenant(a.tenantId, async (tx) => {
        const w = await repo.grantOverride(tx, a, {
          id,
          ...input,
          expiresAt: input.expiresAt ?? null,
          reason,
          userId: ctx.userId,
        });
        if (w.created && w.row)
          // the reason is part of the audit entry: an override of a rule is a decision someone must be able to explain
          await audit.recordIn(tx, a.tenantId, {
            actorUserId: ctx.userId,
            action: 'unlock.override.grant',
            targetType: 'unlock_override',
            // a renewed (expired) override keeps its row id
            targetId: w.row.id as string,
            metadata: {
              offeringId,
              participantId: input.participantId,
              targetKind: input.targetKind,
              targetId: input.targetId,
              reason,
              expiresAt: input.expiresAt ?? null,
            },
          });
        return w;
      });
      assertAccess(r.acc);
      if (!r.row)
        throw new InvalidUnlockRuleError([
          {
            path: r.verdict === 'expired' ? 'expiresAt' : 'participantId',
            message: MESSAGES[r.verdict] ?? 'not valid',
          },
        ]);
      return r.row;
    },

    async revokeOverride(ctx: RequestContext, offeringId: string, overrideId: string) {
      const a = spec(ctx, offeringId, 'unlock.override');
      const r = await db.withTenant(a.tenantId, async (tx) => {
        const w = await repo.revokeOverride(tx, a, overrideId);
        if (w.row)
          await audit.recordIn(tx, a.tenantId, {
            actorUserId: ctx.userId,
            action: 'unlock.override.revoke',
            targetType: 'unlock_override',
            targetId: overrideId,
            metadata: { offeringId },
          });
        return w;
      });
      assertAccess(r.acc);
      if (!r.row) throw new UnlockOverrideNotFoundError();
      return r.row;
    },
  };
}
export type UnlockService = ReturnType<typeof createUnlockService>;
