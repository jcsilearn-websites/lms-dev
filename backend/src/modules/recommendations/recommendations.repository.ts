import { type SQL, sql } from 'drizzle-orm';
import { SETTINGS_LOCK_CLASS, settingsLockKey } from '../../core/locks';
import type { Executor } from '../../db/client';

// SQL only. The rules live in the database (migration 0093): lms.skill_gaps, lms.recommended_items, lms.recommended_programs. Nothing
// here scores an answer.

export type Row = Record<string, unknown>;

const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;

export function createRecommendationsRepository() {
  return {
    /** the caller's membership when they are an active learner of the program, and what a cached answer must still agree with */
    async header(
      tx: Executor,
      t: string,
      userId: string,
      programId: string,
    ): Promise<{ membershipId: string; asOf: string | null; stamp: string } | null> {
      const r = await tx.execute(sql`
        SELECT tm.id AS "membershipId",
               (SELECT s.last_run_at::text FROM lms.skill_rollup_state s WHERE s.tenant_id = tm.tenant_id) AS "asOf",
               concat_ws('|',
                 (SELECT s.last_run_at::text FROM lms.skill_rollup_state s WHERE s.tenant_id = tm.tenant_id),
                 (SELECT x.updated_at::text FROM lms.tenant_settings x WHERE x.tenant_id = tm.tenant_id AND x.key = 'recommendations')) AS stamp
          FROM lms.tenant_memberships tm
         WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'
           AND EXISTS (SELECT 1 FROM lms.batch_learners bl WHERE bl.tenant_id = tm.tenant_id AND bl.membership_id = tm.id
                          AND bl.program_id = ${U(programId)} AND bl.status = 'active')`);
      return (r.rows[0] as never) ?? null;
    },
    async compute(
      tx: Executor,
      t: string,
      programId: string,
      membershipId: string,
      now: Date,
    ): Promise<{ gaps: Row[]; items: Row[]; programs: Row[] }> {
      const args = sql`${U(t)}, ${U(programId)}, ${U(membershipId)}`;
      const r = await tx.execute(sql`
        SELECT json_build_object(
          'gaps', coalesce((SELECT json_agg(json_build_object('skillId', g.skill_id, 'name', s.name, 'percent', g.percent,
                                   'target', g.target, 'source', g.source, 'weak', g.weak)
                                   ORDER BY g.weak DESC, g.percent NULLS LAST, s.name)
                              FROM lms.skill_gaps(${args}) g
                              JOIN lms.skills s ON s.tenant_id = ${U(t)} AND s.id = g.skill_id), '[]'::json),
          'items', coalesce((SELECT json_agg(json_build_object('itemId', i.item_id, 'offeringId', i.offering_id, 'title', i.title,
                                    'kind', i.kind, 'skillId', i.skill_id, 'skillName', i.skill_name, 'locked', i.locked))
                               FROM lms.recommended_items(${args}, ${ts(now)}) i), '[]'::json),
          'programs', coalesce((SELECT json_agg(json_build_object('programId', p.program_id, 'title', p.title,
                                       'skillId', p.skill_id, 'skillName', p.skill_name))
                                  FROM lms.recommended_programs(${args}) p), '[]'::json)) AS doc`);
      return (r.rows[0] as Row).doc as never;
    },

    async programExists(tx: Executor, t: string, programId: string): Promise<boolean> {
      const r = await tx.execute(
        sql`SELECT 1 FROM lms.training_programs WHERE tenant_id = ${U(t)} AND id = ${U(programId)} AND deleted_at IS NULL`,
      );
      return r.rows.length > 0;
    },
    /** false: the item is not an assessment of a course of this program */
    async setPlacement(
      tx: Executor,
      t: string,
      programId: string,
      itemId: string,
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        INSERT INTO lms.placement_tests (tenant_id, program_id, item_id)
        SELECT i.tenant_id, so.program_id, i.id
          FROM lms.content_items i
          JOIN lms.stage_offerings so ON so.tenant_id = i.tenant_id AND so.offering_id = i.offering_id AND so.program_id = ${U(programId)}
         WHERE i.tenant_id = ${U(t)} AND i.id = ${U(itemId)} AND i.kind = 'assessment' AND i.deleted_at IS NULL
         LIMIT 1
        ON CONFLICT (tenant_id, program_id) DO UPDATE SET item_id = EXCLUDED.item_id, updated_at = now()
        RETURNING 1`);
      return r.rows.length > 0;
    },
    async clearPlacement(tx: Executor, t: string, programId: string): Promise<void> {
      await tx.execute(
        sql`DELETE FROM lms.placement_tests WHERE tenant_id = ${U(t)} AND program_id = ${U(programId)}`,
      );
    },

    /** first statement of a settings PATCH: one writer at a time per college (core/locks.ts) */
    async lockSettings(tx: Executor, t: string): Promise<void> {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${settingsLockKey(t)}::text, ${SETTINGS_LOCK_CLASS}::bigint))`,
      );
    },
    async settings(tx: Executor, t: string): Promise<Row> {
      const r = await tx.execute(sql`SELECT lms.recommendation_settings(${U(t)}) AS s`);
      return (r.rows[0] as Row).s as Row;
    },
    async saveSettings(tx: Executor, t: string, value: Row): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.tenant_settings (id, tenant_id, key, value)
        VALUES (lms.uuid_v7(), ${U(t)}, 'recommendations', ${JSON.stringify(value)}::jsonb)
        ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = clock_timestamp()`);
    },
  };
}
export type RecommendationsRepository = ReturnType<typeof createRecommendationsRepository>;
