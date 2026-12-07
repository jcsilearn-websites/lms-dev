import { integer, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Mirrors migration 0086. The app can only SELECT: every write is a definer function.
export const speakingRecordings = lms.table(
  'speaking_recordings',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    attemptId: uuid('attempt_id').notNull(),
    position: smallint('position').notNull(),
    participantId: uuid('participant_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    requestKey: uuid('request_key').notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    declaredSize: integer('declared_size').notNull(),
    durationMs: integer('duration_ms'),
    sha256: text('sha256'),
    status: text('status').notNull().default('pending'),
    deletedReason: text('deleted_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.id] })],
);
