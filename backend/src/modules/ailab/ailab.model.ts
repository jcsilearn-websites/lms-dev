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

// Migration 0101 (step 16 part 2, ADR 0033): the Prompt Arena.
export const ailabPromptChallenges = lms.table('ailab_prompt_challenges', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  brief: text('brief').notNull().default(''),
  taskSpec: text('task_spec').notNull(),
  hiddenContext: text('hidden_context'),
  targetTokens: integer('target_tokens').notNull(),
  maxPromptChars: integer('max_prompt_chars').notNull().default(2000),
  checker: jsonb('checker').notNull(),
  status: text('status').notNull().default('draft'),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabPromptCases = lms.table('ailab_prompt_cases', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  inputText: text('input_text').notNull(),
  expected: jsonb('expected').notNull(),
  visible: boolean('visible').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
});
export const ailabPromptRuns = lms.table('ailab_prompt_runs', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  requestKey: text('request_key').notNull(),
  promptText: text('prompt_text').notNull(),
  reference: boolean('reference').notNull().default(false),
  status: text('status').notNull().default('queued'),
  passed: integer('passed').notNull().default(0),
  total: integer('total').notNull(),
  promptTokensEstimate: integer('prompt_tokens_estimate').notNull(),
  score: integer('score'),
  errorCode: text('error_code'),
  budgetDay: date('budget_day').notNull(),
  createdAt: at('created_at').notNull(),
  startedAt: at('started_at'),
  finishedAt: at('finished_at'),
  touchedAt: at('touched_at').notNull(),
});
export const ailabPromptRunCases = lms.table('ailab_prompt_run_cases', {
  tenantId: uuid('tenant_id').notNull(),
  runId: uuid('run_id').notNull(),
  caseId: uuid('case_id').notNull(),
  position: integer('position').notNull(),
  status: text('status').notNull().default('queued'),
  passed: boolean('passed'),
  outputExcerpt: text('output_excerpt'),
  errorCode: text('error_code'),
  finishedAt: at('finished_at'),
});

// Migration 0102 (step 16 part 3, ADR 0034): seeded data challenges and the Power BI project inspector.
export const ailabDataChallenges = lms.table('ailab_data_challenges', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  key: text('key').notNull(),
  title: text('title').notNull(),
  brief: text('brief').notNull().default(''),
  status: text('status').notNull().default('draft'),
  attemptsCap: integer('attempts_cap').notNull().default(5),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabDataAttempts = lms.table('ailab_data_attempts', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  requestKey: text('request_key').notNull(),
  answers: jsonb('answers').notNull(),
  results: jsonb('results').notNull(),
  correct: integer('correct').notNull(),
  total: integer('total').notNull(),
  score: integer('score').notNull(),
  definitionVersion: integer('definition_version').notNull(),
  seedVersion: integer('seed_version').notNull(),
  createdAt: at('created_at').notNull(),
});
export const ailabDataAttemptCounters = lms.table('ailab_data_attempt_counters', {
  tenantId: uuid('tenant_id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  used: integer('used').notNull(),
});
export const ailabProjectChecks = lms.table('ailab_project_checks', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  fileSha256: text('file_sha256').notNull(),
  parserVersion: integer('parser_version').notNull(),
  formatDetected: text('format_detected').notNull(),
  report: jsonb('report').notNull(),
  score: integer('score'),
  createdAt: at('created_at').notNull(),
});

// Migration 0103 (step 16 part 4, ADR 0035): the Security Lab.
export const ailabSecurityAcks = lms.table('ailab_security_acks', {
  tenantId: uuid('tenant_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  rulesVersion: integer('rules_version').notNull(),
  acceptedAt: at('accepted_at').notNull(),
});
export const ailabSecurityChallenges = lms.table('ailab_security_challenges', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  key: text('key').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  brief: text('brief').notNull().default(''),
  status: text('status').notNull().default('draft'),
  attemptsCap: integer('attempts_cap').notNull().default(5),
  createdBy: uuid('created_by').notNull(),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});
export const ailabSecurityAttempts = lms.table('ailab_security_attempts', {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  requestKey: text('request_key').notNull(),
  answers: jsonb('answers').notNull(),
  results: jsonb('results').notNull(),
  correct: integer('correct').notNull(),
  total: integer('total').notNull(),
  score: integer('score').notNull(),
  definitionVersion: integer('definition_version').notNull(),
  seedVersion: integer('seed_version').notNull(),
  createdAt: at('created_at').notNull(),
});
export const ailabSecurityAttemptCounters = lms.table('ailab_security_attempt_counters', {
  tenantId: uuid('tenant_id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  used: integer('used').notNull(),
});
export const ailabFlagGuesses = lms.table('ailab_flag_guesses', {
  tenantId: uuid('tenant_id').notNull(),
  challengeId: uuid('challenge_id').notNull(),
  membershipId: uuid('membership_id').notNull(),
  puzzleId: text('puzzle_id').notNull(),
  wrongCount: integer('wrong_count').notNull().default(0),
  lockedUntil: at('locked_until'),
  solvedAt: at('solved_at'),
  updatedAt: at('updated_at').notNull(),
});
