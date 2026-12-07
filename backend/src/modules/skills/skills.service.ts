import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { buildPage, normalizePage } from '../../core/pagination';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { isUniqueViolation, pgConstraint } from '../../db/pg-errors';
import type { AuditService } from '../audit';
import { BatchNotFoundError, ProgramNotFoundError } from '../programs';
import {
  InvalidSkillTagsError,
  SkillKeyTakenError,
  SkillNotFoundError,
  SkillTargetNotFoundError,
} from './skills.errors';
import type { Row, SkillsRepository } from './skills.repository';

const scoreOf = (x: Row) => ({
  skillId: String(x.skill_id),
  key: String(x.key),
  name: String(x.name),
  num: String(x.num),
  den: String(x.den),
  evidence: Number(x.evidence),
  percent: x.percent === null ? null : Number(x.percent),
  level: (x.level as string | null) ?? null,
  minPercent: x.min_percent === null ? null : Number(x.min_percent),
  belowMinimum: x.below === true,
});

export function createSkillsService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  skillsRepo: SkillsRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  config?: { rollupBatch: number };
  clock?: () => Date;
}) {
  const { db, skillsRepo: repo, auditService: audit } = deps;
  const rollupBatch = deps.config?.rollupBatch ?? 200;
  const clock = deps.clock ?? (() => new Date());
  const need = (ctx: RequestContext, p: 'training.read' | 'skill.manage'): string => {
    if (!ctx.tenantId || !can(ctx, p)) throw new ForbiddenError();
    return ctx.tenantId;
  };

  return {
    async list(
      ctx: RequestContext,
      q: {
        includeArchived?: boolean | undefined;
        limit?: number | undefined;
        after?: string | undefined;
      },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      const rows = await db.withTenant(t, (tx) =>
        repo.list(tx, t, {
          includeArchived: q.includeArchived === true,
          limit: page.limit,
          after: page.after ?? null,
        }),
      );
      return buildPage(rows as { id: string }[], page.limit);
    },

    async create(
      ctx: RequestContext,
      input: { key: string; name: string; description?: string | undefined },
    ) {
      const t = need(ctx, 'skill.manage');
      const id = newId();
      try {
        return await db.withTenant(t, async (tx) => {
          await repo.insert(tx, t, {
            id,
            key: input.key,
            name: input.name.trim(),
            description: (input.description ?? '').trim(),
            origin: 'tenant',
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'skill.create',
            targetType: 'skill',
            targetId: id,
            metadata: { key: input.key },
          });
          return (await repo.get(tx, t, id)) as Row;
        });
      } catch (err) {
        if (isUniqueViolation(err) && pgConstraint(err) === 'skills_key_key')
          throw new SkillKeyTakenError();
        throw err;
      }
    },

    /** Copies the platform default skills into the college. Idempotent: existing keys are left alone. */
    async copyDefaults(ctx: RequestContext) {
      const t = need(ctx, 'skill.manage');
      return db.withTenant(t, async (tx) => {
        const r = await repo.insertDefaults(tx, t);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'skill.defaults',
          targetType: 'skill',
          metadata: { created: r.created },
        });
        return r;
      });
    },

    async patch(
      ctx: RequestContext,
      id: string,
      p: {
        name?: string | undefined;
        description?: string | undefined;
        archived?: boolean | undefined;
      },
    ) {
      const t = need(ctx, 'skill.manage');
      return db.withTenant(t, async (tx) => {
        const ok = await repo.patch(tx, t, id, {
          ...(p.name !== undefined ? { name: p.name.trim() } : {}),
          ...(p.description !== undefined ? { description: p.description.trim() } : {}),
          ...(p.archived !== undefined ? { archived: p.archived } : {}),
        });
        if (!ok) throw new SkillNotFoundError();
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'skill.update',
          targetType: 'skill',
          targetId: id,
          metadata: { fields: Object.keys(p) },
        });
        return (await repo.get(tx, t, id)) as Row;
      });
    },

    // ------------------------------------------------------------------ rollup (worker) and reports
    /**
     * Refreshes the colleges with change marks (and, once per local day, everyone with an active batch). Idempotent: it recomputes the
     * marked learners from the source and deletes only the marks it claimed, so a second run (or two workers) changes nothing.
     */
    async refreshRollups(opts: { signal?: AbortSignal; maxBatches?: number; now?: Date } = {}) {
      const maxBatches = opts.maxBatches ?? 20;
      const tenants = await db.withoutTenant((c) => repo.rollupTenants(c));
      let batches = 0;
      let remaining = 0;
      for (const tenantId of tenants) {
        for (let i = 0; i < maxBatches; i++) {
          if (opts.signal?.aborted) return { tenants: tenants.length, batches, remaining };
          const left = await db.withoutTenant((c) =>
            repo.rollupRun(c, tenantId, opts.now ?? clock(), rollupBatch),
          );
          batches++;
          if (left === 0) break;
          if (i === maxBatches - 1) remaining += left;
        }
      }
      return { tenants: tenants.length, batches, remaining };
    },
    /** tests and the benchmark: refresh one college until nothing is left */
    async refreshTenant(tenantId: string, now?: Date): Promise<number> {
      let batches = 0;
      for (;;) {
        const left = await db.withoutTenant((c) =>
          repo.rollupRun(c, tenantId, now ?? clock(), rollupBatch),
        );
        batches++;
        if (left === 0 || batches > 10_000) return batches;
      }
    },

    async learnerSkills(ctx: RequestContext, programId: string, membershipId: string) {
      const t = need(ctx, 'training.read');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.programExists(tx, t, programId))) throw new ProgramNotFoundError();
        const [asOf, rows] = await Promise.all([
          repo.asOf(tx, t),
          repo.learnerSkills(tx, t, programId, membershipId),
        ]);
        return { programId, membershipId, asOf, skills: rows.map(scoreOf) };
      });
    },

    /** the caller's own scores; a program they are not in looks like one that does not exist */
    async mySkills(ctx: RequestContext, programId: string) {
      const { tenantId: t, userId } = ctx;
      if (!t || !userId) throw new ForbiddenError();
      return db.withTenant(
        t,
        async (tx) => {
          const head = await repo.myHeader(tx, t, userId, programId);
          if (!head) throw new ProgramNotFoundError();
          const rows = await repo.learnerSkills(tx, t, programId, head.membershipId);
          return { programId, asOf: head.asOf, skills: rows.map(scoreOf) };
        },
        { userId },
      );
    },

    async batchSkills(ctx: RequestContext, batchId: string) {
      const t = need(ctx, 'training.read');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.batchExists(tx, t, batchId))) throw new BatchNotFoundError();
        const asOf = await repo.asOf(tx, t);
        const rows = await repo.batchSkills(tx, t, batchId);
        return {
          batchId,
          asOf,
          learners: Number(rows[0]?.learners ?? 0),
          skills: rows.map((x) => ({
            skillId: String(x.skill_id),
            key: String(x.key),
            name: String(x.name),
            learnersWithEvidence: Number(x.with_evidence),
            percent: x.percent === null ? null : Number(x.percent),
            minPercent: x.min_percent === null ? null : Number(x.min_percent),
            belowMinimum: Number(x.below),
          })),
        };
      });
    },

    async weakSkills(
      ctx: RequestContext,
      batchId: string,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      return db.withTenant(t, async (tx) => {
        if (!(await repo.batchExists(tx, t, batchId))) throw new BatchNotFoundError();
        const asOf = await repo.asOf(tx, t);
        const rows = await repo.weakSkills(tx, t, batchId, page.limit, page.after ?? null);
        const built = buildPage(
          rows.map((x) => ({
            id: String(x.membership_id),
            name: String(x.display_name),
            weak: x.weak,
          })),
          page.limit,
        );
        return {
          asOf,
          items: built.items.map((x) => ({
            membershipId: x.id,
            displayName: x.name,
            weak: x.weak as never,
          })),
          nextCursor: built.nextCursor,
        };
      });
    },

    async getTags(
      ctx: RequestContext,
      q: { targetKind: string; targetId: string; criterionKey?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const ck = q.criterionKey ?? '';
      return db.withTenant(t, async (tx) => ({
        targetKind: q.targetKind,
        targetId: q.targetId,
        criterionKey: ck === '' ? null : ck,
        tags: await repo.tags(tx, t, q.targetKind, q.targetId, ck),
      }));
    },

    /** Replaces the skills of one target (a question, an assessment item or one rubric criterion). */
    async setTags(
      ctx: RequestContext,
      input: {
        targetKind: string;
        targetId: string;
        criterionKey?: string | undefined;
        tags: { skillId: string; weight: number }[];
      },
    ) {
      const t = need(ctx, 'skill.manage');
      const ck = input.criterionKey ?? '';
      if ((input.targetKind === 'rubric_criterion') !== (ck !== ''))
        throw new InvalidSkillTagsError([
          {
            path: 'criterionKey',
            message: 'give a criterion key for a rubric criterion, and only for one',
          },
        ]);
      const ids = input.tags.map((g) => g.skillId);
      if (new Set(ids).size !== ids.length)
        throw new InvalidSkillTagsError([{ path: 'tags', message: 'each skill once' }]);
      return db.withTenant(t, async (tx) => {
        if (!(await repo.targetExists(tx, t, input.targetKind, input.targetId, ck)))
          throw new SkillTargetNotFoundError();
        if ((await repo.countActive(tx, t, ids)) !== ids.length)
          throw new InvalidSkillTagsError([
            { path: 'tags', message: 'each must be an active skill of this college' },
          ]);
        await repo.replaceTags(tx, t, input.targetKind, input.targetId, ck, input.tags);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'skill.tag',
          targetType: input.targetKind,
          targetId: input.targetId,
          metadata: { criterionKey: ck === '' ? null : ck, skills: input.tags.length },
        });
        return {
          targetKind: input.targetKind,
          targetId: input.targetId,
          criterionKey: ck === '' ? null : ck,
          tags: await repo.tags(tx, t, input.targetKind, input.targetId, ck),
        };
      });
    },
  };
}
export type SkillsService = ReturnType<typeof createSkillsService>;
