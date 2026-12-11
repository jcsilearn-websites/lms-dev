import { integer, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0105 (step 17, ADR 0037): what the curriculum loader installed, and the stable keys that make a second run an update.
const at = (name: string) => timestamp(name, { withTimezone: true });

export const curriculumInstalls = lms.table('curriculum_installs', {
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  packageCode: text('package_code').notNull(),
  packageVersion: integer('package_version').notNull(),
  outline: jsonb('outline').notNull(),
  installedAt: at('installed_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const curriculumKeys = lms.table('curriculum_keys', {
  tenantId: uuid('tenant_id').notNull(),
  packageCode: text('package_code').notNull(),
  key: text('key').notNull(),
  kind: text('kind').notNull(),
  targetId: uuid('target_id').notNull(),
  contentHash: text('content_hash').notNull().default(''),
  updatedAt: at('updated_at').notNull().defaultNow(),
});
