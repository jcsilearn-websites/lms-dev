import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';

// SQL only. Program and batch numbers are read from the rollup rows (migration 0094), never from the work itself. The cohort minimum
// is part of the statement: below it, no count other than the head count leaves the database.

export type Row = Record<string, unknown>;

const U = (v: string): SQL => sql`${v}::uuid`;
const WHOLE_PROGRAM = '00000000-0000-0000-0000-000000000000';

export interface CohortDoc {
  programId: string;
  allowed: boolean;
  stats: Row | null;
  items: Row[];
  skills: Row[];
}

export function createCohortsRepository() {
  return {
    /** one statement: the scope, whether the caller may see it, and its rollup rows. null: no such program / batch in this college */
    async read(
      tx: Executor,
      t: string,
      o: {
        programId?: string;
        batchId?: string;
        userId: string;
        wholeCollege: boolean;
        minimum: number;
      },
    ): Promise<CohortDoc | null> {
      const batch = o.batchId ?? WHOLE_PROGRAM;
      const scope = o.batchId
        ? sql`SELECT b.program_id FROM lms.training_batches b WHERE b.tenant_id = ${U(t)} AND b.id = ${U(o.batchId)}`
        : sql`SELECT p.id AS program_id FROM lms.training_programs p WHERE p.tenant_id = ${U(t)} AND p.id = ${U(o.programId as string)} AND p.deleted_at IS NULL`;
      // a trainer sees the batches they train; nobody but a holder of training.read sees a whole program
      const trains = o.batchId
        ? sql`EXISTS (SELECT 1 FROM lms.batch_trainers bt JOIN lms.tenant_memberships tm ON tm.tenant_id = bt.tenant_id AND tm.id = bt.membership_id
                       WHERE bt.tenant_id = ${U(t)} AND bt.batch_id = ${U(o.batchId)} AND bt.status = 'active' AND tm.user_id = ${U(o.userId)})`
        : sql`false`;
      const key = sql`x.tenant_id = ${U(t)} AND x.program_id = sc.program_id AND x.batch_id = ${U(batch)}`;
      const r = await tx.execute(sql`
        WITH sc AS (${scope}),
        who AS (SELECT sc.program_id, (${o.wholeCollege}::boolean OR ${trains}) AS allowed FROM sc),
        st AS (SELECT x.* FROM who sc JOIN lms.program_stats x ON ${key} WHERE sc.allowed)
        SELECT sc.program_id AS "programId", sc.allowed,
          (SELECT json_build_object('learners', st.learners - g.n, 'updating', g.n > 0, 'asOf', st.computed_at,
             'completed', st.completed, 'averageDaysToComplete', st.avg_days_to_complete, 'certificates', st.certificates,
             'xpTotal', st.xp_total, 'xpWeek', st.xp_week, 'activeThisWeek', st.active_week, 'onStreak', st.on_streak)
             FROM st CROSS JOIN LATERAL (SELECT lms.cohort_inactive(${U(t)}, st.member_ids) AS n OFFSET 0) g) AS stats,
          coalesce((SELECT json_agg(json_build_object('itemId', x.item_id, 'title', i.title, 'completed', x.completed)
                                    ORDER BY ts.position, m.position, i.position, i.id)
                      FROM st
                      JOIN lms.program_item_stats x ON ${key}
                      JOIN lms.content_items i ON i.tenant_id = x.tenant_id AND i.id = x.item_id
                      JOIN lms.content_modules m ON m.tenant_id = i.tenant_id AND m.id = i.module_id
                      JOIN lms.stage_offerings so ON so.tenant_id = x.tenant_id AND so.program_id = x.program_id AND so.offering_id = i.offering_id
                      JOIN lms.training_stages ts ON ts.tenant_id = so.tenant_id AND ts.id = so.stage_id
                     WHERE st.learners >= ${o.minimum}), '[]'::json) AS items,
          coalesce((SELECT json_agg(json_build_object('skillId', x.skill_id, 'name', s.name,
                                      'percent', CASE WHEN x.den > 0 THEN round(x.num * 100 / x.den, 1) END,
                                      'learnersWithEvidence', x.with_evidence, 'belowTarget', x.below_target) ORDER BY s.name, s.id)
                      FROM st
                      JOIN lms.program_skill_stats x ON ${key}
                      JOIN lms.skills s ON s.tenant_id = x.tenant_id AND s.id = x.skill_id
                     WHERE st.learners >= ${o.minimum} AND x.with_evidence >= ${o.minimum}), '[]'::json) AS skills
          FROM who sc`);
      return (r.rows[0] as CohortDoc | undefined) ?? null;
    },

    // ---------------------------------------------------------------- the worker (definer functions)
    async tenants(c: Executor): Promise<string[]> {
      const r = await c.execute(sql`SELECT tenant_id FROM lms.program_stats_tenants()`);
      return r.rows.map((x) => String((x as Row).tenant_id));
    },
    async run(
      c: Executor,
      t: string,
      now: Date,
      maxAgeSeconds: number,
      batch: number,
    ): Promise<{ scopes: number; remaining: number }> {
      const r = await c.execute(
        sql`SELECT lms.program_stats_run(${U(t)}, ${now.toISOString()}::timestamptz, ${maxAgeSeconds}, ${batch}) AS r`,
      );
      return (r.rows[0] as Row).r as never;
    },
  };
}
export type CohortsRepository = ReturnType<typeof createCohortsRepository>;
