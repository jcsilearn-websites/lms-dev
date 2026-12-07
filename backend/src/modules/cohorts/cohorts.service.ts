import { COHORT_MINIMUM, type CohortAnalytics } from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { type OpLog, silentLog, startOp } from '../../core/oplog';
import { counter } from '../../core/telemetry';
import type { Database } from '../../db/client';
import { CohortBatchNotFoundError, CohortProgramNotFoundError } from './cohorts.errors';
import type { CohortDoc, CohortsRepository } from './cohorts.repository';

const percent = (n: number, of: number): number => (of > 0 ? Math.round((n * 1000) / of) / 10 : 0);

/**
 * What leaves the service. Below the cohort minimum: the head count and nothing else. When somebody the numbers counted is no longer an
 * active member (`updating`), the head count is the live one and the numbers wait for the next run, which takes such scopes first.
 */
export function shape(programId: string, batchId: string | null, doc: CohortDoc): CohortAnalytics {
  const s = doc.stats;
  const learners = Number(s?.learners ?? 0);
  const suppressed = s !== null && learners < COHORT_MINIMUM;
  const updating = s?.updating === true;
  const open = s !== null && !suppressed && !updating;
  return {
    programId,
    batchId,
    asOf: s?.asOf ? new Date(s.asOf as string).toISOString() : null,
    learners,
    suppressed,
    updating,
    summary: open
      ? {
          completed: Number(s.completed),
          completionRate: percent(Number(s.completed), learners),
          averageDaysToComplete:
            s.averageDaysToComplete === null ? null : Number(s.averageDaysToComplete),
          certificates: Number(s.certificates),
          xpTotal: Number(s.xpTotal),
          xpWeek: Number(s.xpWeek),
          activeThisWeek: Number(s.activeThisWeek),
          onStreak: Number(s.onStreak),
        }
      : null,
    items: open
      ? doc.items.map((i) => ({
          itemId: String(i.itemId),
          title: String(i.title),
          completed: Number(i.completed),
          completionRate: percent(Number(i.completed), learners),
        }))
      : [],
    skills: open ? (doc.skills as unknown as CohortAnalytics['skills']) : [],
  };
}

export function createCohortsService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  cohortsRepo: CohortsRepository;
  config?: { maxAgeSeconds?: number; batch?: number };
  log?: OpLog;
  clock?: () => Date;
}) {
  const { db, cohortsRepo: repo } = deps;
  const log = deps.log ?? silentLog;
  const clock = deps.clock ?? (() => new Date());
  const maxAge = deps.config?.maxAgeSeconds ?? 900;
  const batchSize = deps.config?.batch ?? 20;

  const read = async (ctx: RequestContext, o: { programId?: string; batchId?: string }) => {
    const t = ctx.tenantId;
    if (!t) throw new ForbiddenError();
    return db.withTenant(t, (tx) =>
      repo.read(tx, t, {
        ...o,
        userId: ctx.userId,
        wholeCollege: can(ctx, 'training.read'),
        minimum: COHORT_MINIMUM,
      }),
    );
  };

  return {
    async program(ctx: RequestContext, programId: string): Promise<CohortAnalytics> {
      if (!can(ctx, 'training.read')) throw new ForbiddenError();
      const doc = await read(ctx, { programId });
      if (!doc) throw new CohortProgramNotFoundError();
      return shape(doc.programId, null, doc);
    },

    async batch(ctx: RequestContext, batchId: string): Promise<CohortAnalytics> {
      const doc = await read(ctx, { batchId });
      // a batch that is not yours and a batch that does not exist look the same
      if (!doc?.allowed) throw new CohortBatchNotFoundError();
      return shape(doc.programId, batchId, doc);
    },

    /** rebuilds the numbers that are missing or old, oldest first; stopping it loses nothing */
    async refresh(opts: { signal?: AbortSignal; maxBatches?: number; now?: Date } = {}) {
      const maxBatches = opts.maxBatches ?? 20;
      const tenants = await db.withoutTenant((c) => repo.tenants(c));
      const total = { tenants: tenants.length, scopes: 0, remaining: 0 };
      for (const tenantId of tenants) {
        if (opts.signal?.aborted) break;
        const done = { scopes: 0, remaining: 0 };
        let op: ReturnType<typeof startOp> | undefined;
        try {
          for (let i = 0; i < maxBatches && !opts.signal?.aborted; i++) {
            const r = await db.withoutTenant((c) =>
              repo.run(c, tenantId, opts.now ?? clock(), maxAge, batchSize),
            );
            // a line only when there was something to do: most passes find everything fresh
            if (r.scopes > 0) op ??= startOp(log, 'cohorts.refresh', { tenantId });
            done.scopes += r.scopes;
            done.remaining = r.remaining;
            if (r.remaining === 0 || r.scopes === 0) break;
          }
        } catch (err) {
          (op ?? startOp(log, 'cohorts.refresh', { tenantId })).fail(err, done);
          throw err;
        }
        counter('lms_cohort_rollups_total').add(done.scopes);
        op?.finish(done);
        total.scopes += done.scopes;
        total.remaining += done.remaining;
      }
      return total;
    },
  };
}
export type CohortsService = ReturnType<typeof createCohortsService>;
