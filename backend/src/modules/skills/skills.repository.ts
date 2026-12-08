import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';

// SQL only; the transaction comes from the service (row-level security limits it to the college).
export type Row = Record<string, unknown>;
const skillJson = sql`jsonb_build_object('id', k.id, 'key', k.key, 'name', k.name, 'description', k.description,
  'origin', k.origin, 'archived', k.archived_at IS NOT NULL)`;

export function createSkillsRepository() {
  return {
    async list(
      tx: Executor,
      t: string,
      f: { includeArchived: boolean; limit: number; after: string | null },
    ): Promise<Row[]> {
      const r = await tx.execute(sql`SELECT ${skillJson} AS j, k.id FROM lms.skills k
        WHERE k.tenant_id = ${t}::uuid AND (${f.includeArchived}::boolean OR k.archived_at IS NULL)
          AND (${f.after}::uuid IS NULL OR k.id > ${f.after}::uuid)
        ORDER BY k.id LIMIT ${f.limit + 1}`);
      return r.rows.map((x) => ({ ...(x.j as Row), id: x.id }));
    },
    async get(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`SELECT ${skillJson} AS j FROM lms.skills k
        WHERE k.tenant_id = ${t}::uuid AND k.id = ${id}::uuid`);
      return (r.rows[0]?.j as Row | undefined) ?? null;
    },
    async insert(
      tx: Executor,
      t: string,
      n: { id: string; key: string; name: string; description: string; origin: string },
    ): Promise<void> {
      await tx.execute(sql`INSERT INTO lms.skills (id, tenant_id, key, name, description, origin)
        VALUES (${n.id}::uuid, ${t}::uuid, ${n.key}, ${n.name}, ${n.description}, ${n.origin})`);
    },
    /** Copies the platform default set; a key the college already has is left alone. */
    async insertDefaults(tx: Executor, t: string): Promise<{ created: number; total: number }> {
      const r = await tx.execute(sql`
        WITH ins AS (INSERT INTO lms.skills (id, tenant_id, key, name, description, origin)
                     SELECT lms.uuid_v7(), ${t}::uuid, d.key, d.name, d.description, 'platform_default'
                       FROM lms.default_skill_set() d
                     ON CONFLICT (tenant_id, key) DO NOTHING RETURNING 1)
        SELECT (SELECT count(*) FROM ins)::integer AS created, (SELECT count(*) FROM lms.default_skill_set())::integer AS total`);
      return { created: Number(r.rows[0]?.created ?? 0), total: Number(r.rows[0]?.total ?? 0) };
    },
    async patch(
      tx: Executor,
      t: string,
      id: string,
      p: { name?: string; description?: string; archived?: boolean },
    ): Promise<boolean> {
      const set: SQL[] = [];
      if (p.name !== undefined) set.push(sql`name = ${p.name}`);
      if (p.description !== undefined) set.push(sql`description = ${p.description}`);
      if (p.archived !== undefined)
        set.push(
          sql`archived_at = CASE WHEN ${p.archived}::boolean THEN coalesce(archived_at, now()) END`,
        );
      const r = await tx.execute(sql`UPDATE lms.skills SET ${sql.join(set, sql`, `)}
        WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid RETURNING 1`);
      return r.rows.length > 0;
    },

    // ------------------------------------------------------------ tags
    /** Does the target exist in this college (and, for a criterion, inside the rubric's current version)? */
    async targetExists(
      tx: Executor,
      t: string,
      kind: string,
      id: string,
      criterionKey: string,
    ): Promise<boolean> {
      const q =
        kind === 'question'
          ? sql`SELECT 1 FROM lms.questions WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid`
          : kind === 'content_item'
            ? sql`SELECT 1 FROM lms.content_items WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid AND deleted_at IS NULL`
            : kind === 'assessment_item'
              ? sql`SELECT 1 FROM lms.content_items WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid AND kind = 'assessment' AND deleted_at IS NULL`
              : sql`SELECT 1 FROM lms.rubrics r JOIN lms.rubric_versions v ON v.tenant_id = r.tenant_id AND v.id = r.current_version_id
                   WHERE r.tenant_id = ${t}::uuid AND r.id = ${id}::uuid
                     AND EXISTS (SELECT 1 FROM jsonb_array_elements(v.criteria) c WHERE c->>'id' = ${criterionKey})`;
      return (await tx.execute(q)).rows.length > 0;
    },
    async countActive(tx: Executor, t: string, ids: string[]): Promise<number> {
      if (ids.length === 0) return 0;
      const r = await tx.execute(sql`SELECT count(*)::integer AS n FROM lms.skills
        WHERE tenant_id = ${t}::uuid AND id = ANY (${`{${ids.join(',')}}`}::uuid[]) AND archived_at IS NULL`);
      return Number(r.rows[0]?.n ?? 0);
    },
    async replaceTags(
      tx: Executor,
      t: string,
      kind: string,
      id: string,
      criterionKey: string,
      tags: { skillId: string; weight: number }[],
    ): Promise<void> {
      await tx.execute(sql`DELETE FROM lms.skill_tags
        WHERE tenant_id = ${t}::uuid AND target_kind = ${kind} AND target_id = ${id}::uuid AND criterion_key = ${criterionKey}`);
      if (tags.length === 0) return;
      await tx.execute(sql`INSERT INTO lms.skill_tags (tenant_id, skill_id, target_kind, target_id, criterion_key, weight)
        SELECT ${t}::uuid, x.skill_id, ${kind}, ${id}::uuid, ${criterionKey}, x.weight
          FROM jsonb_to_recordset(${JSON.stringify(tags.map((g) => ({ skill_id: g.skillId, weight: g.weight })))}::jsonb)
               AS x(skill_id uuid, weight smallint)`);
    },
    async tags(
      tx: Executor,
      t: string,
      kind: string,
      id: string,
      criterionKey: string,
    ): Promise<Row[]> {
      const r =
        await tx.execute(sql`SELECT g.skill_id AS "skillId", k.key, k.name, g.weight::integer AS weight
        FROM lms.skill_tags g JOIN lms.skills k ON k.tenant_id = g.tenant_id AND k.id = g.skill_id
        WHERE g.tenant_id = ${t}::uuid AND g.target_kind = ${kind} AND g.target_id = ${id}::uuid AND g.criterion_key = ${criterionKey}
        ORDER BY k.key`);
      return r.rows;
    },
    // ---- the rollup (system job: no tenant context; the definer functions do the work)
    async rollupTenants(tx: Executor): Promise<string[]> {
      const r = await tx.execute(sql`SELECT tenant_id FROM lms.skill_rollup_tenants()`);
      return r.rows.map((x) => String(x.tenant_id));
    },
    async rollupRun(tx: Executor, t: string, now: Date, max: number): Promise<number> {
      const r = await tx.execute(
        sql`SELECT lms.skill_rollup_run(${t}::uuid, ${now.toISOString()}::timestamptz, ${max}::integer) AS n`,
      );
      return Number(r.rows[0]?.n ?? 0);
    },
    // ---- reports: the stored scores only
    async programExists(tx: Executor, t: string, id: string): Promise<boolean> {
      const r = await tx.execute(
        sql`SELECT 1 FROM lms.training_programs WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid AND deleted_at IS NULL`,
      );
      return r.rows.length > 0;
    },
    async batchExists(tx: Executor, t: string, id: string): Promise<boolean> {
      const r = await tx.execute(
        sql`SELECT 1 FROM lms.training_batches WHERE tenant_id = ${t}::uuid AND id = ${id}::uuid`,
      );
      return r.rows.length > 0;
    },
    async asOf(tx: Executor, t: string): Promise<string | null> {
      const r = await tx.execute(
        sql`SELECT last_run_at FROM lms.skill_rollup_state WHERE tenant_id = ${t}::uuid`,
      );
      const v = r.rows[0]?.last_run_at;
      return v ? new Date(v as string | Date).toISOString() : null;
    },
    /** the caller's membership when they are an active learner of the program, and when the scores were last worked out */
    async myHeader(
      tx: Executor,
      t: string,
      userId: string,
      programId: string,
    ): Promise<{ membershipId: string; asOf: string | null } | null> {
      const r = await tx.execute(sql`
        SELECT tm.id, (SELECT s.last_run_at FROM lms.skill_rollup_state s WHERE s.tenant_id = tm.tenant_id) AS as_of
          FROM lms.tenant_memberships tm
         WHERE tm.tenant_id = ${t}::uuid AND tm.user_id = ${userId}::uuid AND tm.status = 'active'
           AND EXISTS (SELECT 1 FROM lms.batch_learners bl WHERE bl.tenant_id = tm.tenant_id AND bl.membership_id = tm.id
                          AND bl.program_id = ${programId}::uuid AND bl.status = 'active')`);
      const row = r.rows[0];
      if (!row) return null;
      const asOf = row.as_of ? new Date(row.as_of as string).toISOString() : null;
      return { membershipId: row.id as string, asOf };
    },
    async learnerSkills(tx: Executor, t: string, programId: string, membershipId: string) {
      const r = await tx.execute(sql`
        SELECT ps.skill_id, k.key, k.name, trim_scale(round(coalesce(s.num, 0), 4))::text AS num, trim_scale(coalesce(s.den, 0))::text AS den,
               coalesce(s.evidence, 0) AS evidence,
               lms.round_frac(s.num * 100, s.den, 'half_up', 1)::float8 AS percent,
               (SELECT l->>'name' FROM jsonb_array_elements(ps.levels) l
                 WHERE s.den > 0 AND s.num * 100 >= (l->>'minPercent')::numeric * s.den
                 ORDER BY (l->>'minPercent')::numeric DESC LIMIT 1) AS level,
               ps.min_percent::float8 AS min_percent,
               coalesce(s.den > 0 AND ps.min_percent IS NOT NULL AND s.num * 100 < ps.min_percent * s.den, false) AS below
          FROM lms.program_skills ps
          JOIN lms.skills k ON k.tenant_id = ps.tenant_id AND k.id = ps.skill_id
          LEFT JOIN lms.learner_skill_scores s ON s.tenant_id = ps.tenant_id AND s.program_id = ps.program_id
                AND s.skill_id = ps.skill_id AND s.membership_id = ${membershipId}::uuid
         WHERE ps.tenant_id = ${t}::uuid AND ps.program_id = ${programId}::uuid
         ORDER BY k.key`);
      return r.rows;
    },
    async batchSkills(tx: Executor, t: string, batchId: string) {
      const r = await tx.execute(sql`
        WITH b AS (SELECT program_id FROM lms.training_batches WHERE tenant_id = ${t}::uuid AND id = ${batchId}::uuid),
        l AS (SELECT bl.membership_id FROM lms.batch_learners bl
               WHERE bl.tenant_id = ${t}::uuid AND bl.batch_id = ${batchId}::uuid AND bl.status = 'active')
        SELECT ps.skill_id, k.key, k.name, ps.min_percent::float8 AS min_percent,
               (SELECT count(*) FROM l)::integer AS learners,
               count(s.den) FILTER (WHERE s.den > 0)::integer AS with_evidence,
               lms.round_frac(round(sum(s.num) FILTER (WHERE s.den > 0), 12) * 100, sum(s.den) FILTER (WHERE s.den > 0), 'half_up', 1)::float8 AS percent,
               count(*) FILTER (WHERE s.den > 0 AND ps.min_percent IS NOT NULL AND s.num * 100 < ps.min_percent * s.den)::integer AS below
          FROM b JOIN lms.program_skills ps ON ps.tenant_id = ${t}::uuid AND ps.program_id = b.program_id
          JOIN lms.skills k ON k.tenant_id = ps.tenant_id AND k.id = ps.skill_id
          LEFT JOIN l ON true
          LEFT JOIN lms.learner_skill_scores s ON s.tenant_id = ps.tenant_id AND s.program_id = ps.program_id
                AND s.skill_id = ps.skill_id AND s.membership_id = l.membership_id
         GROUP BY ps.skill_id, k.key, k.name, ps.min_percent
         ORDER BY k.key`);
      return r.rows;
    },
    /** learners of a batch with at least one skill below its minimum, keyset on the membership id */
    async weakSkills(
      tx: Executor,
      t: string,
      batchId: string,
      limit: number,
      after: string | null,
    ) {
      const r = await tx.execute(sql`
        WITH b AS (SELECT program_id FROM lms.training_batches WHERE tenant_id = ${t}::uuid AND id = ${batchId}::uuid),
        pg AS (SELECT bl.membership_id FROM lms.batch_learners bl
                WHERE bl.tenant_id = ${t}::uuid AND bl.batch_id = ${batchId}::uuid AND bl.status = 'active'
                  AND (${after}::uuid IS NULL OR bl.membership_id > ${after}::uuid))
        SELECT pg.membership_id, u.display_name, w.weak
          FROM pg JOIN lms.member_identity u ON u.tenant_id = ${t}::uuid AND u.membership_id = pg.membership_id
          CROSS JOIN LATERAL (
            SELECT coalesce(jsonb_agg(jsonb_build_object('skillId', ps.skill_id, 'key', k.key, 'name', k.name,
                     'percent', lms.round_frac(s.num * 100, s.den, 'half_up', 1), 'minPercent', ps.min_percent) ORDER BY k.key), '[]'::jsonb) AS weak
              FROM b JOIN lms.program_skills ps ON ps.tenant_id = ${t}::uuid AND ps.program_id = b.program_id AND ps.min_percent IS NOT NULL
              JOIN lms.skills k ON k.tenant_id = ps.tenant_id AND k.id = ps.skill_id
              JOIN lms.learner_skill_scores s ON s.tenant_id = ps.tenant_id AND s.program_id = ps.program_id
                   AND s.skill_id = ps.skill_id AND s.membership_id = pg.membership_id
             WHERE s.den > 0 AND s.num * 100 < ps.min_percent * s.den OFFSET 0) w
         WHERE jsonb_array_length(w.weak) > 0
         ORDER BY pg.membership_id LIMIT ${limit + 1}`);
      return r.rows;
    },
  };
}
export type SkillsRepository = ReturnType<typeof createSkillsRepository>;
