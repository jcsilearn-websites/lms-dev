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
  };
}
export type SkillsRepository = ReturnType<typeof createSkillsRepository>;
