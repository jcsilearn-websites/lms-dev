import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, lms } from '../../db/lms-schema';

// Migration 0075 (step 15, ADR 0028).
// the courses module owns this enum; declared again here so this model does not import another module
const participationType = lms.enum('participation_type', ['instructor', 'assistant', 'learner']);
export const trainingPrograms = lms.table('training_programs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  code: text('code').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  durationWeeks: smallint('duration_weeks').notNull().default(12),
  status: text('status').notNull().default('draft'),
  completionRules: jsonb('completion_rules').notNull().default({}),
  levelThresholds: jsonb('level_thresholds').notNull(),
  finalItemId: uuid('final_item_id'),
  requirePlatformApproval: boolean('require_platform_approval').notNull().default(false),
  showScoresInVerification: boolean('show_scores_in_verification').notNull().default(false),
  origin: text('origin').notNull().default('tenant'),
  packageCode: text('package_code'),
  packageVersion: integer('package_version'),
  requestKey: uuid('request_key').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const programSkills = lms.table('program_skills', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  skillId: uuid('skill_id').notNull(),
  levels: jsonb('levels').notNull(),
  minPercent: numeric('min_percent', { precision: 5, scale: 2 }),
});

export const trainingStages = lms.table('training_stages', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  position: smallint('position').notNull(),
  title: text('title').notNull(),
  milestoneItemId: uuid('milestone_item_id'),
});

export const stageOfferings = lms.table('stage_offerings', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  stageId: uuid('stage_id').notNull(),
  offeringId: uuid('offering_id').notNull(),
});

export const trainingBatches = lms.table('training_batches', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  name: text('name').notNull(),
  startDate: date('start_date').notNull(),
  status: text('status').notNull().default('planned'),
  requestKey: uuid('request_key').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const batchLearners = lms.table('batch_learners', {
  tenantId: uuid('tenant_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  status: text('status').notNull().default('active'),
  enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp('removed_at', { withTimezone: true }),
});

export const batchTrainers = lms.table('batch_trainers', {
  tenantId: uuid('tenant_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  participation: participationType('participation').notNull(),
  status: text('status').notNull().default('active'),
});

// Migration 0077 (completion evaluator snapshots, append-only).
export const programEvaluations = lms.table('program_evaluations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull(),
  eligible: boolean('eligible').notNull(),
  level: text('level'),
  overallNum: numeric('overall_num'),
  overallDen: numeric('overall_den'),
  rules: jsonb('rules').notNull(),
  contentHash: text('content_hash').notNull(),
});

// Migration 0080 (step 15, ADR 0028): what staff did about a learner. The app can only INSERT and SELECT.
export const learnerInterventions = lms.table('learner_interventions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  authorUserId: uuid('author_user_id').notNull(),
  kind: text('kind').notNull(),
  note: text('note').notNull(),
  followUpOn: date('follow_up_on', { mode: 'string' }),
  createdAt: createdAt(),
});
