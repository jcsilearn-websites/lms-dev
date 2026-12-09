import { bigint, boolean, date, integer, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0100 (step 16, ADR 0032): the AI Skills Lab. Shared foundation (cache, budget, call log, usage, interactions) and domain 1.
const at = (name: string) => timestamp(name, { withTimezone: true });

export const ailabLlmCache = lms.table('ailab_llm_cache', {
  tenantId: uuid('tenant_id').notNull(),
  keyHash: text('key_hash').notNull(),
  model: text('model').notNull(),
  response: text('response').notNull(),
  inputTokens: integer('input_tokens').notNull(),
  outputTokens: integer('output_tokens').notNull(),
  createdBy: uuid('created_by'),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
});
export const ailabBudgetDays = lms.table('ailab_budget_days', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  day: date('day').notNull(),
  calls: integer('calls').notNull(),
});
export const ailabBudgetTenantDays = lms.table('ailab_budget_tenant_days', {
  tenantId: uuid('tenant_id').notNull(),
  day: date('day').notNull(),
  calls: integer('calls').notNull(),
});
export const ailabLlmCalls = lms.table('ailab_llm_calls', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  feature: text('feature').notNull(),
  status: text('status').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: at('created_at').notNull(),
});
export const ailabUsageMonths = lms.table('ailab_usage_months', {
  tenantId: uuid('tenant_id').notNull(),
  month: date('month').notNull(),
  calls: bigint('calls', { mode: 'number' }).notNull().default(0),
  inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
  outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
});
export const ailabInteractions = lms.table('ailab_interactions', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  kind: text('kind').notNull(),
  prompt: text('prompt').notNull(),
  answer: text('answer').notNull(),
  createdAt: at('created_at').notNull(),
});
export const ailabCorpora = lms.table('ailab_corpora', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  version: integer('version').notNull().default(1),
  status: text('status').notNull().default('active'),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabDocuments = lms.table('ailab_documents', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  corpusId: uuid('corpus_id').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  position: integer('position').notNull().default(0),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabGoldQuestions = lms.table('ailab_gold_questions', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  corpusId: uuid('corpus_id').notNull(),
  question: text('question').notNull(),
  expectedSnippet: text('expected_snippet').notNull(),
  visible: boolean('visible').notNull().default(false),
  position: integer('position').notNull().default(0),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabRagRuns = lms.table('ailab_rag_runs', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  corpusId: uuid('corpus_id').notNull(),
  corpusVersion: integer('corpus_version').notNull(),
  membershipId: uuid('membership_id').notNull(),
  chunkSize: integer('chunk_size').notNull(),
  overlap: integer('overlap').notNull(),
  topK: integer('top_k').notNull(),
  hits: integer('hits').notNull(),
  total: integer('total').notNull(),
  details: jsonb('details').notNull().default([]),
  createdAt: at('created_at').notNull(),
});
