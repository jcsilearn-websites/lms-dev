import type {
  RecommendationSettings,
  Recommendations,
  UpdateRecommendationSettings,
} from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { counter, histogram, LATENCY_BUCKETS } from '../../core/telemetry';
import type { Database } from '../../db/client';
import type { AuditService } from '../audit';
import { NotAPlacementItemError, PlacementProgramNotFoundError } from './recommendations.errors';
import type { RecommendationsRepository, Row } from './recommendations.repository';

const CACHE_ENTRIES = 2000;

/** the sentence a learner reads: which weakness, and why this answers it */
export const itemReason = (skill: string, locked: boolean): string =>
  locked
    ? `Weak in ${skill}: this item trains ${skill}. It opens after earlier work is done.`
    : `Weak in ${skill}: this item trains ${skill}.`;
export const programReason = (skill: string): string =>
  `Weak in ${skill}: this program trains ${skill}.`;

export function createRecommendationsService(deps: {
  db: Pick<Database, 'withTenant'>;
  recommendationsRepo: RecommendationsRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  config?: { cacheTtlMs?: number };
  clock?: () => Date;
}) {
  const { db, recommendationsRepo: repo, auditService: audit } = deps;
  const clock = deps.clock ?? (() => new Date());
  const ttl = deps.config?.cacheTtlMs ?? 30_000;
  // per college, learner and program: nobody can be handed another person's answer
  const cache = new Map<string, { stamp: string; until: number; value: Recommendations }>();

  const need = (ctx: RequestContext, p: 'training.manage' | 'reward.manage'): string => {
    if (!ctx.tenantId || !can(ctx, p)) throw new ForbiddenError();
    return ctx.tenantId;
  };

  return {
    /** the caller's OWN recommendations in a program they are enrolled in */
    async mine(ctx: RequestContext, programId: string): Promise<Recommendations> {
      const t = ctx.tenantId;
      if (!t) throw new ForbiddenError();
      return db.withTenant(
        t,
        async (tx) => {
          const head = await repo.header(tx, t, ctx.userId, programId);
          // not enrolled and no such program look the same
          if (!head) throw new PlacementProgramNotFoundError();
          const key = `${t}|${head.membershipId}|${programId}`;
          const now = clock();
          const hit = cache.get(key);
          if (hit && hit.stamp === head.stamp && hit.until > now.getTime()) {
            counter('lms_recommendation_cache_total').add(1, { result: 'hit' });
            return hit.value;
          }
          counter('lms_recommendation_cache_total').add(1, { result: 'miss' });
          const from = Date.now();
          const doc = await repo.compute(tx, t, programId, head.membershipId, now);
          histogram('lms_recommendation_seconds', '', LATENCY_BUCKETS).record(
            (Date.now() - from) / 1000,
          );
          const value: Recommendations = {
            programId,
            asOf: head.asOf ? new Date(head.asOf).toISOString() : null,
            gaps: doc.gaps as unknown as Recommendations['gaps'],
            items: doc.items.map((i) => ({
              itemId: String(i.itemId),
              offeringId: String(i.offeringId),
              title: String(i.title),
              kind: String(i.kind),
              skillId: String(i.skillId),
              locked: i.locked === true,
              reason: itemReason(String(i.skillName), i.locked === true),
            })),
            programs: doc.programs.map((p) => ({
              programId: String(p.programId),
              title: String(p.title),
              skillId: String(p.skillId),
              reason: programReason(String(p.skillName)),
            })),
          };
          if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value as string);
          cache.set(key, { stamp: head.stamp, until: now.getTime() + ttl, value });
          return value;
        },
        { userId: ctx.userId },
      );
    },

    async setPlacement(ctx: RequestContext, programId: string, itemId: string | null) {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.programExists(tx, t, programId)))
          throw new PlacementProgramNotFoundError();
        if (itemId === null) await repo.clearPlacement(tx, t, programId);
        else if (!(await repo.setPlacement(tx, t, programId, itemId)))
          throw new NotAPlacementItemError();
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'program.placement_test',
          targetType: 'training_program',
          targetId: programId,
          metadata: { itemId },
        });
        return { programId, itemId };
      });
    },

    async getSettings(ctx: RequestContext): Promise<RecommendationSettings> {
      const t = need(ctx, 'reward.manage');
      return (await db.withTenant(t, (tx) =>
        repo.settings(tx, t),
      )) as unknown as RecommendationSettings;
    },

    async updateSettings(
      ctx: RequestContext,
      body: UpdateRecommendationSettings,
    ): Promise<RecommendationSettings> {
      const t = need(ctx, 'reward.manage');
      return db.withTenant(t, async (tx) => {
        await repo.lockSettings(tx, t);
        const before = await repo.settings(tx, t);
        const after: Row = { ...before, ...body };
        await repo.saveSettings(tx, t, after);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'recommendations.settings_changed',
          targetType: 'tenant',
          targetId: t,
          metadata: { before, after },
        });
        return after as unknown as RecommendationSettings;
      });
    },
  };
}
export type RecommendationsService = ReturnType<typeof createRecommendationsService>;
