import { sql } from 'drizzle-orm';
import { bigint, integer, numeric, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0094 (step 15 C): program and batch analytics rollups. batch_id = the zero id means the whole program.
export const programStats = lms.table('program_stats', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  learners: integer('learners').notNull(),
  completed: integer('completed').notNull(),
  avgDaysToComplete: numeric('avg_days_to_complete', { precision: 8, scale: 1 }),
  certificates: integer('certificates').notNull(),
  xpTotal: bigint('xp_total', { mode: 'number' }).notNull(),
  xpWeek: bigint('xp_week', { mode: 'number' }).notNull(),
  activeWeek: integer('active_week').notNull(),
  onStreak: integer('on_streak').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
  batchRef: uuid('batch_ref').generatedAlwaysAs(
    sql`NULLIF(batch_id, '00000000-0000-0000-0000-000000000000'::uuid)`,
  ),
  memberIds: uuid('member_ids').array().notNull().default([]),
});

export const programItemStats = lms.table('program_item_stats', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  itemId: uuid('item_id').notNull(),
  completed: integer('completed').notNull(),
});

export const programSkillStats = lms.table('program_skill_stats', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  skillId: uuid('skill_id').notNull(),
  num: numeric('num').notNull(),
  den: numeric('den').notNull(),
  withEvidence: integer('with_evidence').notNull(),
  belowTarget: integer('below_target').notNull(),
});
