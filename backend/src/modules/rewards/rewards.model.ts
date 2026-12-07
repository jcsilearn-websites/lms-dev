import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  integer,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, lms } from '../../db/lms-schema';

// Migrations 0091 (XP ledger, streaks, badges) and 0092 (leaderboards), step 15 C, ADR 0030.
const at = (name: string) => timestamp(name, { withTimezone: true });
// migration 0096: derived from board_kind / board_id so that each can carry a tenant foreign key
const boardRefs = () => ({
  batchRef: uuid('batch_ref').generatedAlwaysAs(
    sql`CASE WHEN board_kind = 'batch' THEN board_id END`,
  ),
  programRef: uuid('program_ref').generatedAlwaysAs(
    sql`CASE WHEN board_kind = 'program' THEN board_id END`,
  ),
});

export const xpEvents = lms.table('xp_events', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  sourceType: text('source_type').notNull(),
  sourceId: uuid('source_id').notNull(),
  offeringId: uuid('offering_id'),
  programId: uuid('program_id'),
  occurredAt: at('occurred_at').notNull(),
  notBefore: at('not_before').notNull(),
});

export const xpLedger = lms.table('xp_ledger', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  sourceType: text('source_type').notNull(),
  sourceId: uuid('source_id').notNull(),
  offeringId: uuid('offering_id'),
  programId: uuid('program_id'),
  points: integer('points').notNull(),
  occurredAt: at('occurred_at').notNull(),
  localDay: date('local_day').notNull(),
  awardedAt: at('awarded_at').notNull(),
});

export const learnerRewards = lms.table('learner_rewards', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  totalXp: integer('total_xp').notNull(),
  itemsCompleted: integer('items_completed').notNull(),
  assessmentsPassed: integer('assessments_passed').notNull(),
  milestones: integer('milestones').notNull(),
  certificates: integer('certificates').notNull(),
  streakRun: integer('streak_run').notNull(),
  longestStreak: integer('longest_streak').notNull(),
  lastActiveDay: date('last_active_day').notNull(),
  lastBridgeDay: date('last_bridge_day'),
  updatedAt: at('updated_at').notNull(),
});

export const badges = lms.table('badges', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  metric: text('metric').notNull(),
  threshold: integer('threshold').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
});

export const learnerBadges = lms.table('learner_badges', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  badgeId: uuid('badge_id').notNull(),
  awardedAt: at('awarded_at').notNull(),
});

export const leaderboardPrefs = lms.table('leaderboard_prefs', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  showName: boolean('show_name').notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const leaderboardMarks = lms.table(
  'leaderboard_marks',
  {
    tenantId: uuid('tenant_id').notNull(),
    boardKind: text('board_kind').notNull(),
    boardId: uuid('board_id').notNull(),
    id: uuid('id').notNull(),
    ...boardRefs(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.boardKind, t.boardId, t.id] })],
);

export const leaderboardState = lms.table('leaderboard_state', {
  tenantId: uuid('tenant_id').notNull(),
  boardKind: text('board_kind').notNull(),
  boardId: uuid('board_id').notNull(),
  version: bigint('version', { mode: 'number' }).notNull(),
  refreshedAt: at('refreshed_at').notNull(),
  weekStart: date('week_start').notNull(),
  ...boardRefs(),
});

export const leaderboardRows = lms.table('leaderboard_rows', {
  tenantId: uuid('tenant_id').notNull(),
  boardKind: text('board_kind').notNull(),
  boardId: uuid('board_id').notNull(),
  period: text('period').notNull(),
  rank: integer('rank').notNull(),
  membershipId: uuid('membership_id').notNull(),
  xp: integer('xp').notNull(),
  ...boardRefs(),
});
