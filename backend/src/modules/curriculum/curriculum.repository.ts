import { sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';
import type { CurriculumOutline } from './curriculum.outline';

const uuids = (ids: string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

export interface KeyRow {
  key: string;
  kind: string;
  targetId: string;
  contentHash: string;
}

/** What one member has done, in one statement: their courses, completed items, best released exam scores and hand-ins. */
export interface MyProgressRows {
  offerings: string[];
  completed: string[];
  attempted: { itemId: string; percent: number | null }[];
  submitted: string[];
}

export function createCurriculumRepository() {
  return {
    async outline(tx: Executor, tenantId: string): Promise<CurriculumOutline | null> {
      const r = await tx.execute(
        sql`SELECT outline FROM lms.curriculum_installs WHERE tenant_id = ${tenantId} ORDER BY installed_at DESC LIMIT 1`,
      );
      return (r.rows[0]?.outline as CurriculumOutline | undefined) ?? null;
    },

    async saveInstall(
      tx: Executor,
      tenantId: string,
      v: { programId: string; code: string; version: number; outline: CurriculumOutline },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.curriculum_installs (tenant_id, program_id, package_code, package_version, outline)
        VALUES (${tenantId}, ${v.programId}, ${v.code}, ${v.version}, ${JSON.stringify(v.outline)}::jsonb)
        ON CONFLICT (tenant_id, program_id) DO UPDATE
          SET package_version = excluded.package_version, outline = excluded.outline, updated_at = now()`);
    },

    async keys(tx: Executor, tenantId: string, code: string): Promise<KeyRow[]> {
      const r = await tx.execute(sql`
        SELECT key, kind, target_id AS "targetId", content_hash AS "contentHash"
          FROM lms.curriculum_keys WHERE tenant_id = ${tenantId} AND package_code = ${code}`);
      return r.rows as unknown as KeyRow[];
    },

    async saveKey(tx: Executor, tenantId: string, code: string, v: KeyRow): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.curriculum_keys (tenant_id, package_code, key, kind, target_id, content_hash)
        VALUES (${tenantId}, ${code}, ${v.key}, ${v.kind}, ${v.targetId}, ${v.contentHash})
        ON CONFLICT (tenant_id, package_code, key) DO UPDATE
          SET target_id = excluded.target_id, content_hash = excluded.content_hash, updated_at = now()`);
    },

    async myProgress(
      tx: Executor,
      tenantId: string,
      userId: string,
      offeringIds: string[],
    ): Promise<MyProgressRows> {
      const r = await tx.execute(sql`
        WITH me AS MATERIALIZED (
          SELECT cp.id, cp.offering_id
            FROM lms.tenant_memberships tm
            JOIN lms.course_participants cp ON cp.tenant_id = tm.tenant_id AND cp.membership_id = tm.id
           WHERE tm.tenant_id = ${tenantId} AND tm.user_id = ${userId} AND tm.status = 'active'
             AND cp.status = 'active' AND cp.participation = 'learner'
             AND cp.offering_id = ANY(${uuids(offeringIds)}))
        SELECT
          coalesce((SELECT jsonb_agg(offering_id) FROM me), '[]'::jsonb) AS offerings,
          coalesce((SELECT jsonb_agg(p.item_id) FROM me JOIN lms.item_progress p
                      ON p.tenant_id = ${tenantId} AND p.participant_id = me.id
                     WHERE p.completed_at IS NOT NULL), '[]'::jsonb) AS completed,
          coalesce((SELECT jsonb_agg(jsonb_build_object('itemId', x.item_id, 'percent', x.percent))
                      FROM (SELECT a.assessment_item_id AS item_id,
                                   max(CASE WHEN a.status = 'graded' AND a.max_score > 0
                                             AND lms.results_visible(s.results_visibility, s.closes_at, a.released_at)
                                            THEN round(a.score * 100 / a.max_score, 1) END) AS percent
                              FROM me
                              JOIN lms.attempts a ON a.tenant_id = ${tenantId} AND a.participant_id = me.id
                              JOIN lms.assessments s ON s.tenant_id = a.tenant_id AND s.item_id = a.assessment_item_id
                             WHERE a.status <> 'in_progress'
                             GROUP BY a.assessment_item_id) x), '[]'::jsonb) AS attempted,
          coalesce((SELECT jsonb_agg(DISTINCT sub.assignment_item_id) FROM me JOIN lms.submissions sub
                      ON sub.tenant_id = ${tenantId} AND sub.participant_id = me.id), '[]'::jsonb) AS submitted`);
      return r.rows[0] as unknown as MyProgressRows;
    },

    /** Per exam: how many learners there are, how many handed in, how many passed. Counts only. */
    async examCounts(
      tx: Executor,
      tenantId: string,
      examItemIds: string[],
    ): Promise<{ itemId: string; learners: number; attempted: number; passed: number }[]> {
      const r = await tx.execute(sql`
        SELECT s.item_id AS "itemId",
               (SELECT count(*)::int FROM lms.course_participants cp
                 WHERE cp.tenant_id = s.tenant_id AND cp.offering_id = s.offering_id
                   AND cp.participation = 'learner' AND cp.status = 'active') AS learners,
               count(x.participant_id)::int AS attempted,
               count(*) FILTER (WHERE x.best >= coalesce(s.passing_score, 0))::int AS passed
          FROM lms.assessments s
          LEFT JOIN LATERAL (
            SELECT a.participant_id, max(a.score * 100 / nullif(a.max_score, 0)) AS best
              FROM lms.attempts a
             WHERE a.tenant_id = s.tenant_id AND a.assessment_item_id = s.item_id AND a.status = 'graded'
             GROUP BY a.participant_id) x ON true
         WHERE s.tenant_id = ${tenantId} AND s.item_id = ANY(${uuids(examItemIds)})
         GROUP BY s.tenant_id, s.item_id, s.offering_id`);
      return r.rows as unknown as {
        itemId: string;
        learners: number;
        attempted: number;
        passed: number;
      }[];
    },
  };
}
export type CurriculumRepository = ReturnType<typeof createCurriculumRepository>;
