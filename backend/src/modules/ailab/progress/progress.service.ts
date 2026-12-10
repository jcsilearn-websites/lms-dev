import {
  AILAB_DOMAINS,
  type AilabDomain,
  PROGRESS_RULES,
  type Progress,
  SECURITY_LIMITS,
  SECURITY_RULES_VERSION,
  type Summary,
} from '../../../contracts';
import { can } from '../../../core/authz';
import type { RequestContext } from '../../../core/context';
import { ForbiddenError } from '../../../core/errors';
import type { Database } from '../../../db/client';
import { AilabDisabledError, NotAMemberError } from '../ailab.errors';
import { bucketOf, type Counts, levelOf, meanScore, nextStepOf } from './levels';
import type { AilabProgressRepository } from './progress.repository';

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0);

const emptyCounts = (): Counts => ({ published: 0, attempted: 0, atLeast60: 0, atLeast80: 0 });

export function createAilabProgressService(deps: {
  db: Pick<Database, 'withTenant'>;
  ailabProgressRepo: AilabProgressRepository;
  clock?: () => Date;
}) {
  const { db, ailabProgressRepo: repo } = deps;
  const clock = deps.clock ?? (() => new Date());
  const gate = (g: { membershipId: string | null; settings: Row }) => {
    if (!g.membershipId) throw new NotAMemberError();
    if (g.settings.enabled !== true) throw new AilabDisabledError();
  };

  return {
    /** the caller's own progress in the four domains; computed from their attempts now */
    async mine(ctx: RequestContext): Promise<Progress> {
      if (!ctx.tenantId || !can(ctx, 'ailab.use')) throw new ForbiddenError();
      const t = ctx.tenantId;
      const g = await db.withTenant(t, (tx) =>
        repo.mine(tx, t, ctx.userId, SECURITY_RULES_VERSION, SECURITY_LIMITS.puzzlesPerChallenge),
      );
      gate(g);
      const rows = g.rows as {
        domain: AilabDomain;
        challengeId: string | null;
        title: string;
        best: number | null;
      }[];
      return {
        practitionerScore: PROGRESS_RULES.practitionerScore,
        provenScore: PROGRESS_RULES.provenScore,
        domains: AILAB_DOMAINS.map((domain) => {
          const mine = rows.filter((r) => r.domain === domain);
          const c = emptyCounts();
          let sum = 0;
          let best = 0;
          for (const r of mine) {
            c.published += 1;
            if (r.best !== null) {
              c.attempted += 1;
              if (r.best >= PROGRESS_RULES.practitionerScore) c.atLeast60 += 1;
              if (r.best >= PROGRESS_RULES.provenScore) c.atLeast80 += 1;
              sum += r.best;
              best = Math.max(best, r.best);
            }
          }
          const needsRules = domain === 'security' && !g.acked && c.published > 0;
          const level = levelOf(c);
          return {
            domain,
            published: c.published,
            attempted: c.attempted,
            atLeast60: c.atLeast60,
            atLeast80: c.atLeast80,
            level,
            // the RAG Lab IS its best hit rate; the other domains the mean over what is published
            score: c.published < 1 ? null : domain === 'llm' ? best : meanScore(sum, c.published),
            challenges: mine.map((r) => ({
              challengeId: r.challengeId,
              title: r.title,
              best: r.best === null ? null : num(r.best),
            })),
            needsRules,
            nextStep: nextStepOf(domain, c, level, needsRules),
          };
        }),
      };
    },

    /** the HOD view: counts and a histogram per domain, no member named; a domain below the minimum shows only its head count */
    async summary(ctx: RequestContext): Promise<Summary> {
      if (!ctx.tenantId || !can(ctx, 'ailab.manage')) throw new ForbiddenError();
      const t = ctx.tenantId;
      const g = await db.withTenant(t, (tx) =>
        repo.summary(
          tx,
          t,
          ctx.userId,
          SECURITY_RULES_VERSION,
          SECURITY_LIMITS.puzzlesPerChallenge,
        ),
      );
      gate(g);
      const published = new Map(
        (g.published as { domain: string; n: number }[]).map((p) => [p.domain, num(p.n)]),
      );
      const groups = g.groups as {
        domain: AilabDomain;
        att: number;
        n60: number;
        n80: number;
        sum: number;
        members: number;
      }[];
      return {
        asOf: clock().toISOString(),
        scope: 'college',
        members: num(g.members),
        minMembers: PROGRESS_RULES.summaryMinMembers,
        domains: AILAB_DOMAINS.map((domain) => {
          const pub = published.get(domain) ?? 0;
          let attempted = 0;
          let practitioner = 0;
          let proven = 0;
          let total = 0;
          const histogram = Array.from({ length: PROGRESS_RULES.histogramBuckets }, () => 0);
          for (const r of groups.filter((x) => x.domain === domain)) {
            const n = num(r.members);
            const level = levelOf({
              published: pub,
              attempted: num(r.att),
              atLeast60: num(r.n60),
              atLeast80: num(r.n80),
            });
            const score = meanScore(num(r.sum), pub);
            attempted += n;
            if (level === 'practitioner' || level === 'proven') practitioner += n;
            if (level === 'proven') proven += n;
            total += score * n;
            histogram[bucketOf(score)] = (histogram[bucketOf(score)] ?? 0) + n;
          }
          const suppressed = attempted < PROGRESS_RULES.summaryMinMembers;
          return {
            domain,
            published: pub,
            attempted,
            suppressed,
            practitioner: suppressed ? null : practitioner,
            proven: suppressed ? null : proven,
            averageBest: suppressed ? null : Math.floor((2 * total + attempted) / (2 * attempted)),
            histogram: suppressed ? null : histogram,
          };
        }),
      };
    },
  };
}
export type AilabProgressService = ReturnType<typeof createAilabProgressService>;
