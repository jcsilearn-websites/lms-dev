import { Type } from '@sinclair/typebox';
import {
  COMMON_ERRORS,
  SecurityAnswerKeySchema,
  SecurityAttemptBodySchema,
  SecurityAttemptListSchema,
  SecurityAttemptResponseSchema,
  SecurityChallengeDetailSchema,
  SecurityChallengeInputSchema,
  SecurityChallengeListSchema,
  SecurityChallengeParamsSchema,
  SecurityChallengePatchSchema,
  SecurityFileParamsSchema,
  SecurityFlagBodySchema,
  SecurityFlagResponseSchema,
  SecurityLeaderboardSchema,
  SecurityManagedChallengeSchema,
  SecurityManagedListSchema,
  SecurityMemberParamsSchema,
  SecurityPuzzleParamsSchema,
  SecurityRulesBodySchema,
  SecurityRulesSchema,
} from '../../../contracts';

const tags = ['ailab'];
const binary = Type.String({ format: 'binary' });

export const rulesSchema = {
  tags,
  summary: 'The Security Lab rules of engagement (current version) and whether I accepted them',
  response: { 200: SecurityRulesSchema, ...COMMON_ERRORS },
};
export const acceptRulesSchema = {
  tags,
  summary: 'Accept the current rules of engagement (idempotent; a stale version is refused)',
  body: SecurityRulesBodySchema,
  response: { 200: SecurityRulesSchema, ...COMMON_ERRORS },
};
export const listSchema = {
  tags,
  summary:
    'The published Security Lab challenges, with attempts left and my best score (needs the rules accepted)',
  response: { 200: SecurityChallengeListSchema, ...COMMON_ERRORS },
};
export const detailSchema = {
  tags,
  summary:
    'One Security Lab challenge: the brief and MY material (log questions, code snippets, puzzles); never an expected value',
  params: SecurityChallengeParamsSchema,
  response: { 200: SecurityChallengeDetailSchema, ...COMMON_ERRORS },
};
export const fileSchema = {
  tags,
  summary: 'One generated file of mine (regenerated from my seed, never stored); an attachment',
  params: SecurityFileParamsSchema,
  response: { 200: binary, 304: Type.Null(), ...COMMON_ERRORS },
};
export const zipSchema = {
  tags,
  summary: 'All my files as one ZIP (streamed); an attachment',
  params: SecurityChallengeParamsSchema,
  response: { 200: binary, 304: Type.Null(), ...COMMON_ERRORS },
};
export const attemptSchema = {
  tags,
  summary:
    'Submit answers (log questions or code-review parts): idempotent by requestKey, the attempt cap is atomic; correct / incorrect per part, never an expected value',
  params: SecurityChallengeParamsSchema,
  body: SecurityAttemptBodySchema,
  response: { 200: SecurityAttemptResponseSchema, ...COMMON_ERRORS },
};
export const attemptsSchema = {
  tags,
  summary: 'My attempts at this challenge',
  params: SecurityChallengeParamsSchema,
  response: { 200: SecurityAttemptListSchema, ...COMMON_ERRORS },
};
export const flagSchema = {
  tags,
  summary:
    'Guess the flag of one puzzle: compared in constant time; ten wrong guesses lock the puzzle for fifteen minutes (counted atomically)',
  params: SecurityPuzzleParamsSchema,
  body: SecurityFlagBodySchema,
  response: { 200: SecurityFlagResponseSchema, ...COMMON_ERRORS },
};
export const leaderboardSchema = {
  tags,
  summary:
    'The leaderboard: best score, then fewer attempts, then earlier; names only for members who chose to show theirs',
  params: SecurityChallengeParamsSchema,
  response: { 200: SecurityLeaderboardSchema, ...COMMON_ERRORS },
};

export const managedListSchema = {
  tags,
  summary: 'Security challenges of this college and the ones that can still be installed (staff)',
  response: { 200: SecurityManagedListSchema, ...COMMON_ERRORS },
};
export const installSchema = {
  tags,
  summary: 'Install a Security Lab challenge of the registry as a draft (staff)',
  body: SecurityChallengeInputSchema,
  response: { 201: SecurityManagedChallengeSchema, ...COMMON_ERRORS },
};
export const patchSchema = {
  tags,
  summary: 'Edit title, brief and attempts cap, publish or archive (staff)',
  params: SecurityChallengeParamsSchema,
  body: SecurityChallengePatchSchema,
  response: { 200: SecurityManagedChallengeSchema, ...COMMON_ERRORS },
};
export const answerKeySchema = {
  tags,
  summary:
    'The expected values of ONE member (answers, lines, flags), to verify their work (staff; audited)',
  params: SecurityMemberParamsSchema,
  response: { 200: SecurityAnswerKeySchema, ...COMMON_ERRORS },
};
