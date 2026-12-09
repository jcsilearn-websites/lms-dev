import { Type } from '@sinclair/typebox';
import {
  COMMON_ERRORS,
  DataAnswerKeySchema,
  DataAttemptBodySchema,
  DataAttemptListSchema,
  DataAttemptResponseSchema,
  DataChallengeDetailSchema,
  DataChallengeInputSchema,
  DataChallengeListSchema,
  DataChallengeParamsSchema,
  DataChallengePatchSchema,
  DataFileParamsSchema,
  DataLeaderboardSchema,
  DataManagedChallengeSchema,
  DataManagedListSchema,
  DataMemberParamsSchema,
  ProjectCheckListSchema,
  ProjectCheckSchema,
} from '../../../contracts';

const tags = ['ailab'];
const binary = Type.String({ format: 'binary' });

export const listSchema = {
  tags,
  summary: 'The published data challenges, with attempts left and my best score',
  response: { 200: DataChallengeListSchema, ...COMMON_ERRORS },
};
export const detailSchema = {
  tags,
  summary:
    'One data challenge: the brief, the files, MY question texts (named month and category come from my seed), the hints once I scored 100',
  params: DataChallengeParamsSchema,
  response: { 200: DataChallengeDetailSchema, ...COMMON_ERRORS },
};
export const fileSchema = {
  tags,
  summary:
    'One generated data file of mine (regenerated from my seed, never stored); an attachment',
  params: DataFileParamsSchema,
  response: { 200: binary, 304: Type.Null(), ...COMMON_ERRORS },
};
export const zipSchema = {
  tags,
  summary: 'All my data files as one ZIP (streamed); an attachment',
  params: DataChallengeParamsSchema,
  response: { 200: binary, 304: Type.Null(), ...COMMON_ERRORS },
};
export const attemptSchema = {
  tags,
  summary:
    'Submit answers: idempotent by requestKey, the attempt cap is atomic; the answer says correct / incorrect per question, never an expected value',
  params: DataChallengeParamsSchema,
  body: DataAttemptBodySchema,
  response: { 200: DataAttemptResponseSchema, ...COMMON_ERRORS },
};
export const attemptsSchema = {
  tags,
  summary: 'My attempts at this challenge',
  params: DataChallengeParamsSchema,
  response: { 200: DataAttemptListSchema, ...COMMON_ERRORS },
};
export const leaderboardSchema = {
  tags,
  summary:
    'The leaderboard: best score, then fewer attempts, then earlier; names only for members who chose to show theirs',
  params: DataChallengeParamsSchema,
  response: { 200: DataLeaderboardSchema, ...COMMON_ERRORS },
};

export const managedListSchema = {
  tags,
  summary: 'Data challenges of this college and the ones that can still be installed (staff)',
  response: { 200: DataManagedListSchema, ...COMMON_ERRORS },
};
export const installSchema = {
  tags,
  summary: 'Install a data challenge of the registry as a draft (staff)',
  body: DataChallengeInputSchema,
  response: { 201: DataManagedChallengeSchema, ...COMMON_ERRORS },
};
export const patchSchema = {
  tags,
  summary: 'Edit title, brief and attempts cap, publish or archive (staff)',
  params: DataChallengeParamsSchema,
  body: DataChallengePatchSchema,
  response: { 200: DataManagedChallengeSchema, ...COMMON_ERRORS },
};
export const answerKeySchema = {
  tags,
  summary: 'The expected answers of ONE member, to verify their attempts (staff; audited)',
  params: DataMemberParamsSchema,
  response: { 200: DataAnswerKeySchema, ...COMMON_ERRORS },
};

export const projectCheckSchema = {
  tags,
  summary:
    'Check a zipped Power BI Project (multipart field "file"): a structural report and a rubric score; the file is never stored',
  consumes: ['multipart/form-data'],
  response: { 200: ProjectCheckSchema, ...COMMON_ERRORS },
};
export const projectChecksSchema = {
  tags,
  summary: 'My earlier project checks',
  response: { 200: ProjectCheckListSchema, ...COMMON_ERRORS },
};
