import { numeric, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0093 (step 15 C): placement tests and the skill-gap profile they seed.
export const placementTests = lms.table('placement_tests', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  itemId: uuid('item_id').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const diagnosticScores = lms.table('diagnostic_scores', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  skillId: uuid('skill_id').notNull(),
  num: numeric('num').notNull(),
  den: numeric('den').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
});
