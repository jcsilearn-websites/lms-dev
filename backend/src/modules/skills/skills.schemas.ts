import {
  COMMON_ERRORS,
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
