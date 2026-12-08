import { bigint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0079 (step 15, ADR 0028).
export const certificates = lms.table('certificates', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  programId: uuid('program_id').notNull(),
  batchId: uuid('batch_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  evaluationId: uuid('evaluation_id').notNull(),
  level: text('level').notNull(),
  code: text('code').notNull(),
  signature: text('signature').notNull(),
  status: text('status').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
  issuedBy: uuid('issued_by').notNull(),
  platformApprovedAt: timestamp('platform_approved_at', { withTimezone: true }),
  platformApprovedBy: uuid('platform_approved_by'),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: uuid('revoked_by'),
  revokeReason: text('revoke_reason'),
  revocationLedgerAt: timestamp('revocation_ledger_at', { withTimezone: true }),
  requestKey: uuid('request_key').notNull(),
  pdfState: text('pdf_state').notNull().default('none'),
  pdfKey: text('pdf_key'),
  pdfSize: bigint('pdf_size', { mode: 'number' }),
  pdfSha256: text('pdf_sha256'),
  pdfGeneratedAt: timestamp('pdf_generated_at', { withTimezone: true }),
  pdfPurgeAfter: timestamp('pdf_purge_after', { withTimezone: true }),
});
