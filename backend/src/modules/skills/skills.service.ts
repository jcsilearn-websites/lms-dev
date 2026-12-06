import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { buildPage, normalizePage } from '../../core/pagination';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { isUniqueViolation, pgConstraint } from '../../db/pg-errors';
import type { AuditService } from '../audit';
import {
  InvalidSkillTagsError,
  SkillKeyTakenError,
  SkillNotFoundError,
  SkillTargetNotFoundError,
} from './skills.errors';
import type { Row, SkillsRepository } from './skills.repository';

export function createSkillsService(deps: {
  db: Pick<Database, 'withTenant'>;
  skillsRepo: SkillsRepository;
  auditService: Pick<AuditService, 'recordIn'>;
}) {
  const { db, skillsRepo: repo, auditService: audit } = deps;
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
