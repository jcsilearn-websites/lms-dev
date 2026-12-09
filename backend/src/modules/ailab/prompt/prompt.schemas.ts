import { Type } from '@sinclair/typebox';
import {
  COMMON_ERRORS,
  PromptCaseInputSchema,
  PromptCaseParamsSchema,
  PromptCasePatchSchema,
  PromptChallengeDetailSchema,
  PromptChallengeInputSchema,
  PromptChallengeListSchema,
  PromptChallengeParamsSchema,
  PromptChallengePatchSchema,
  PromptLeaderboardSchema,
  PromptManagedDetailSchema,
  PromptManagedListSchema,
  PromptRunBodySchema,
  PromptRunDetailSchema,
  PromptRunHistoryQuerySchema,
  PromptRunHistorySchema,
  PromptRunParamsSchema,
  PromptRunStartedSchema,
  PromptTryBodySchema,
} from '../../../contracts';

const tags = ['ailab'];
const noContent = { 204: Type.Null(), ...COMMON_ERRORS };

export const listChallengesSchema = {
  tags,
  summary: 'The published Prompt Arena challenges, with my best score',
  response: { 200: PromptChallengeListSchema, ...COMMON_ERRORS },
};
export const getChallengeSchema = {
  tags,
  summary:
    'One challenge: the brief, the task and the visible cases (hidden cases only as a count)',
  params: PromptChallengeParamsSchema,
  response: { 200: PromptChallengeDetailSchema, ...COMMON_ERRORS },
};
export const leaderboardSchema = {
  tags,
  summary: 'Best score per learner (ties: fewer estimated tokens, then the earlier run)',
  params: PromptChallengeParamsSchema,
  response: { 200: PromptLeaderboardSchema, ...COMMON_ERRORS },
};
export const startRunSchema = {
  tags,
  summary:
    'Run a prompt against every case of a challenge (machine graded in the background). Idempotent by requestKey; answers 202 at once',
  params: PromptChallengeParamsSchema,
  body: PromptRunBodySchema,
  response: { 202: PromptRunStartedSchema, ...COMMON_ERRORS },
};
export const getRunSchema = {
  tags,
  summary:
    'A run and its cases. Poll with If-None-Match: 304 while nothing moved. A hidden case shows pass / fail only',
  params: PromptRunParamsSchema,
  response: { 200: PromptRunDetailSchema, 304: Type.Null(), ...COMMON_ERRORS },
};
export const historySchema = {
  tags,
  summary: 'My runs of a challenge, newest first (keyset)',
  params: PromptChallengeParamsSchema,
  querystring: PromptRunHistoryQuerySchema,
  response: { 200: PromptRunHistorySchema, ...COMMON_ERRORS },
};

// ---------------------------------------------------------------- staff
export const managedListSchema = {
  tags,
  summary: 'Every challenge of the college (staff)',
  response: { 200: PromptManagedListSchema, ...COMMON_ERRORS },
};
export const managedDetailSchema = {
  tags,
  summary: 'One challenge with its confidential text and every case (staff)',
  params: PromptChallengeParamsSchema,
  response: { 200: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const createChallengeSchema = {
  tags,
  summary: 'Create a challenge (a draft)',
  body: PromptChallengeInputSchema,
  response: { 201: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const duplicateChallengeSchema = {
  tags,
  summary:
    'Copy a challenge and its cases into a new draft titled "(v2)" (no runs are copied): the way to fix a locked challenge',
  params: PromptChallengeParamsSchema,
  response: { 201: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const patchChallengeSchema = {
  tags,
  summary:
    'Change a challenge, publish or archive it (its cases and grading rules are locked once learners have run it)',
  params: PromptChallengeParamsSchema,
  body: PromptChallengePatchSchema,
  response: { 200: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const deleteChallengeSchema = {
  tags,
  summary: 'Delete a challenge nobody has run',
  params: PromptChallengeParamsSchema,
  response: noContent,
};
export const createCaseSchema = {
  tags,
  summary: 'Add a test case (at most 12)',
  params: PromptChallengeParamsSchema,
  body: PromptCaseInputSchema,
  response: { 201: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const patchCaseSchema = {
  tags,
  summary: 'Change a test case',
  params: PromptCaseParamsSchema,
  body: PromptCasePatchSchema,
  response: { 200: PromptManagedDetailSchema, ...COMMON_ERRORS },
};
export const deleteCaseSchema = {
  tags,
  summary: 'Delete a test case',
  params: PromptCaseParamsSchema,
  response: noContent,
};
export const tryReferenceSchema = {
  tags,
  summary:
    'Try a reference prompt through the same pipeline, without touching any leaderboard (counts against the AI budget)',
  params: PromptChallengeParamsSchema,
  body: PromptTryBodySchema,
  response: { 202: PromptRunStartedSchema, ...COMMON_ERRORS },
};
