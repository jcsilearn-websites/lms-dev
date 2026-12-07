import { type SQL, sql } from 'drizzle-orm';

/**
 * Tags new QUESTIONS with skills as part of another module's statement (the bulk import): `from` yields (question_id, skill_id,
 * weight). A skill archived or removed meanwhile is skipped by the join.
 */
export function questionSkillTagsFrom(tenantId: string, from: SQL): SQL {
  return sql`INSERT INTO lms.skill_tags (tenant_id, skill_id, target_kind, target_id, weight)
    SELECT k.tenant_id, k.id, 'question', x.question_id, x.weight
      FROM ${from}
      JOIN lms.skills k ON k.tenant_id = ${tenantId}::uuid AND k.id = x.skill_id AND k.archived_at IS NULL`;
}
