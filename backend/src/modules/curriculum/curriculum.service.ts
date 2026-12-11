import type { CareerPath, CurriculumView } from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import type { Database } from '../../db/client';
import type { CurriculumOutline } from './curriculum.outline';
import { careerPath, curriculumView, emptyPath } from './curriculum.path';
import type { CurriculumRepository, KeyRow } from './curriculum.repository';

export function createCurriculumService(deps: {
  db: Pick<Database, 'withTenant'>;
  curriculumRepo: CurriculumRepository;
}) {
  const { db, curriculumRepo: repo } = deps;
  const tenantOf = (ctx: RequestContext, permission: 'ailab.use' | 'training.manage') => {
    if (!ctx.tenantId || !can(ctx, permission)) throw new ForbiddenError();
    return ctx.tenantId;
  };

  return {
    /** The caller's own path. Only their own rows are read. */
    async myPath(ctx: RequestContext): Promise<CareerPath> {
      const t = tenantOf(ctx, 'ailab.use');
      return db.withTenant(t, async (tx) => {
        const outline = await repo.outline(tx, t);
        if (!outline) return emptyPath;
        const offerings = [
          ...outline.domains.flatMap((d) => d.levels.map((l) => l.offeringId)),
          outline.capstone.offeringId,
        ];
        return careerPath(outline, await repo.myProgress(tx, t, ctx.userId, offerings));
      });
    },

    /** The syllabus, outcomes and exam counts for the college's training administrators. */
    async view(ctx: RequestContext): Promise<CurriculumView> {
      const t = tenantOf(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        const outline = await repo.outline(tx, t);
        if (!outline)
          return {
            installed: false,
            title: '',
            minimum: 0,
            outcomesStatus: '',
            programOutcomes: [],
            domains: [],
          };
        const exams = outline.domains.flatMap((d) => d.levels.map((l) => l.exam.itemId));
        return curriculumView(outline, await repo.examCounts(tx, t, exams));
      });
    },

    // ---------------------------------------------------------------- the loader's bookkeeping (owner command, no route)
    async keys(tenantId: string, code: string): Promise<Map<string, KeyRow>> {
      const rows = await db.withTenant(tenantId, (tx) => repo.keys(tx, tenantId, code));
      return new Map(rows.map((r) => [r.key, r]));
    },
    saveKey(tenantId: string, code: string, row: KeyRow): Promise<void> {
      return db.withTenant(tenantId, (tx) => repo.saveKey(tx, tenantId, code, row));
    },
    saveInstall(
      tenantId: string,
      v: { programId: string; code: string; version: number; outline: CurriculumOutline },
    ): Promise<void> {
      return db.withTenant(tenantId, (tx) => repo.saveInstall(tx, tenantId, v));
    },
  };
}
export type CurriculumService = ReturnType<typeof createCurriculumService>;
