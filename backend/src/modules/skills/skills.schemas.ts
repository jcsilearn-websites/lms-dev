import {
  BatchParamsSchema,
  BatchSkillsSchema,
  COMMON_ERRORS,
  LearnerSkillsParamsSchema,
  LearnerSkillsSchema,
  MySkillsSchema,
  ProgramParamsSchema,
  SkillDefaultsResultSchema,
  SkillInputSchema,
  SkillListQuerySchema,
  SkillPageSchema,
  SkillParamsSchema,
  SkillPatchSchema,
  SkillSchema,
  SkillTagsInputSchema,
  SkillTagsQuerySchema,
  SkillTagsSchema,
  WeakSkillsPageSchema,
  WeakSkillsQuerySchema,
} from '../../contracts';

const tags = ['skills'];
export const listSchema = {
  tags,
  summary: 'The skills of the college (keyset)',
  querystring: SkillListQuerySchema,
  response: { 200: SkillPageSchema, ...COMMON_ERRORS },
};
export const createSchema = {
  tags,
  summary: 'Create a skill',
  body: SkillInputSchema,
  response: { 201: SkillSchema, ...COMMON_ERRORS },
};
export const defaultsSchema = {
  tags,
  summary: 'Copy the platform default employability skills into the college (idempotent)',
  response: { 200: SkillDefaultsResultSchema, ...COMMON_ERRORS },
};
export const patchSchema = {
  tags,
  summary: 'Rename, describe, archive or restore a skill',
  params: SkillParamsSchema,
  body: SkillPatchSchema,
  response: { 200: SkillSchema, ...COMMON_ERRORS },
};
export const getTagsSchema = {
  tags,
  summary: 'The skills a question, assessment item or rubric criterion is tagged with',
  querystring: SkillTagsQuerySchema,
  response: { 200: SkillTagsSchema, ...COMMON_ERRORS },
};
export const setTagsSchema = {
  tags,
  summary:
    'Replace the skill tags (with weights) of a question, assessment item or rubric criterion',
  body: SkillTagsInputSchema,
  response: { 200: SkillTagsSchema, ...COMMON_ERRORS },
};

export const learnerSkillsSchema = {
  tags,
  summary:
    "One learner's stored skill scores in a training program (exact num / den, rounded once for display)",
  params: LearnerSkillsParamsSchema,
  response: { 200: LearnerSkillsSchema, ...COMMON_ERRORS },
};
export const batchSkillsSchema = {
  tags,
  summary:
    'The skills of a batch: pooled percent, learners with evidence and learners below the minimum',
  params: BatchParamsSchema,
  response: { 200: BatchSkillsSchema, ...COMMON_ERRORS },
};
export const weakSkillsSchema = {
  tags,
  summary: 'Learners of a batch with a skill below its minimum, and which skills (keyset)',
  params: BatchParamsSchema,
  querystring: WeakSkillsQuerySchema,
  response: { 200: WeakSkillsPageSchema, ...COMMON_ERRORS },
};

export const mySkillsSchema = {
  tags,
  summary: "The caller's stored skill scores in a program they are enrolled in",
  params: ProgramParamsSchema,
  response: { 200: MySkillsSchema, ...COMMON_ERRORS },
};
