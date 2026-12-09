import type { AilabSettings, AilabStatus, UpdateAilabSettings } from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import type { Database } from '../../db/client';
import type { AuditService } from '../audit';
import { AilabProviderNotReadyError, NotAMemberError } from './ailab.errors';
import type { AilabRepository } from './ailab.repository';

export function createAilabService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  ailabRepo: AilabRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  /** a college cannot switch the lab on while the provider is the mock one in production */
  providerReady: boolean;
  clock?: () => Date;
}) {
  const { db, ailabRepo: repo, auditService: audit } = deps;
  const clock = deps.clock ?? (() => new Date());

  return {
    /** What the sidebar needs; works while the lab is off (so the page can say so). */
    async status(ctx: RequestContext): Promise<AilabStatus> {
      const t = ctx.tenantId;
      if (!t || !can(ctx, 'ailab.use')) throw new ForbiddenError();
      return db.withTenant(t, async (tx) => {
        const g = await repo.gate(tx, t, ctx.userId, null, clock());
        if (!g.membershipId) throw new NotAMemberError();
        return {
          enabled: g.settings.enabled === true,
          canManage: can(ctx, 'ailab.manage'),
          dailyCallsPerMember: Number(g.settings.dailyCallsPerMember),
          callsUsedToday: await repo.callsUsedToday(tx, t, g.membershipId, clock()),
          aiAvailable: deps.providerReady,
        };
      });
    },

    async getSettings(ctx: RequestContext): Promise<AilabSettings> {
      const t = ctx.tenantId;
      if (!t || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
      return (await db.withTenant(t, (tx) => repo.settings(tx, t))) as unknown as AilabSettings;
    },

    async updateSettings(ctx: RequestContext, body: UpdateAilabSettings): Promise<AilabSettings> {
      const t = ctx.tenantId;
      if (!t || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
      if (body.enabled === true && !deps.providerReady) throw new AilabProviderNotReadyError();
      return db.withTenant(t, async (tx) => {
        await repo.lockSettings(tx, t); // read-merge-write: one admin at a time
        const before = await repo.settings(tx, t);
        const after = { ...before, ...body };
        await repo.saveSettings(tx, t, after);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'ailab.settings_changed',
          targetType: 'tenant',
          targetId: t,
          metadata: { before, after },
        });
        return after as unknown as AilabSettings;
      });
    },

    /** worker: expired cache, call log and questions after 30 days, old budget rows. Returns rows deleted. */
    async purge(batch = 1000): Promise<number> {
      let total = 0;
      for (let i = 0; i < 100; i++) {
        const n = await db.withoutTenant((c) => repo.purge(c, clock(), batch));
        total += n;
        if (n < batch) break;
      }
      return total;
    },
  };
}
export type AilabService = ReturnType<typeof createAilabService>;
