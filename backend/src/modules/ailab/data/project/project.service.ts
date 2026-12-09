import { DATA_LIMITS, type ProjectCheck } from '../../../../contracts';
import { can } from '../../../../core/authz';
import type { RequestContext } from '../../../../core/context';
import { ForbiddenError, TooManyRequestsError } from '../../../../core/errors';
import { type OpLog, silentLog, startOp } from '../../../../core/oplog';
import { newId } from '../../../../core/uuid';
import type { Database } from '../../../../db/client';
import { AilabDisabledError, NotAMemberError } from '../../ailab.errors';
import { inspectProject, PARSER_VERSION } from './inspect';
import type { ProjectRepository, Row } from './project.repository';

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(v as string)).toISOString();
const view = (r: Row): ProjectCheck => ({
  id: r.id as string,
  format: r.format as ProjectCheck['format'],
  score: r.score === null ? null : Number(r.score),
  fileSha256: r.fileSha256 as string,
  report: r.report as ProjectCheck['report'],
  createdAt: iso(r.createdAt),
});

export function createProjectService(deps: {
  db: Pick<Database, 'withTenant'>;
  projectRepo: ProjectRepository;
  /** per member, per minute (the strict tier's store; handed over by app.ts) */
  limiter?: { hit(key: string, windowMs: number): Promise<{ count: number }> } | null;
  log?: OpLog;
  clock?: () => Date;
}) {
  const { db, projectRepo: repo } = deps;
  const log = deps.log ?? silentLog;
  const clock = deps.clock ?? (() => new Date());
  const tenantOf = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
    return ctx.tenantId;
  };

  return {
    /** the bytes were read by the controller (5 MB at most); they are parsed here and never stored */
    async check(ctx: RequestContext, bytes: Buffer): Promise<ProjectCheck> {
      const t = tenantOf(ctx);
      if (deps.limiter) {
        const hit = await deps.limiter.hit(`ailab-pbi|${t}|${ctx.userId}`, 60_000);
        if (hit.count > DATA_LIMITS.projectChecksPerMinute)
          throw new TooManyRequestsError(
            'rate_limited',
            'You can check 5 projects a minute. Try again in a moment.',
          );
      }
      const op = startOp(log, 'ailab.project_check', { tenantId: t, bytes: bytes.length });
      try {
        const r = await inspectProject(bytes);
        const row = await db.withTenant(t, async (tx) => {
          const inserted = await repo.insert(tx, t, ctx.userId, {
            id: newId(),
            sha256: r.sha256,
            parserVersion: PARSER_VERSION,
            format: r.format,
            report: r.report,
            score: r.score,
            now: clock(),
          });
          if (inserted) return inserted;
          const g = await repo.member(tx, t, ctx.userId);
          if (!g.membershipId) throw new NotAMemberError();
          throw new AilabDisabledError();
        });
        op.finish({ readable: r.report.readable, score: r.score ?? -1 });
        return view(row);
      } catch (err) {
        op.fail(err);
        throw err;
      }
    },

    async list(ctx: RequestContext): Promise<{ items: ProjectCheck[] }> {
      const t = tenantOf(ctx);
      const g = await db.withTenant(t, (tx) =>
        repo.list(tx, t, ctx.userId, DATA_LIMITS.projectChecksListed),
      );
      if (!g.membershipId) throw new NotAMemberError();
      if (g.settings.enabled !== true) throw new AilabDisabledError();
      return { items: g.rows.map(view) };
    },
  };
}
export type ProjectService = ReturnType<typeof createProjectService>;
