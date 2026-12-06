import { date, integer, numeric, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { createdAt, lms } from '../../db/lms-schema';

// Migration 0075 (step 15, ADR 0028).
export const skills = lms.table('skills', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  origin: text('origin').notNull().default('tenant'),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const skillTags = lms.table('skill_tags', {
  tenantId: uuid('tenant_id').notNull(),
  skillId: uuid('skill_id').notNull(),
  targetKind: text('target_kind').notNull(),
  targetId: uuid('target_id').notNull(),
  criterionKey: text('criterion_key').notNull().default(''),
  weight: smallint('weight').notNull(),
  createdAt: createdAt(),
});

// Migration 0076 (skill rollup).
export const skillDirty = lms.table('skill_dirty', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  markedAt: timestamp('marked_at', { withTimezone: true }).notNull().defaultNow(),
});

export const learnerSkillScores = lms.table('learner_skill_scores', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  skillId: uuid('skill_id').notNull(),
  num: numeric('num').notNull(),
  den: numeric('den').notNull(),
  evidence: integer('evidence').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
});

export const skillRollupState = lms.table('skill_rollup_state', {
  tenantId: uuid('tenant_id').primaryKey(),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }).notNull(),
  lastFullDay: date('last_full_day'),
});
