import {
  BatchAnalyticsParamsSchema,
  COMMON_ERRORS,
  CohortAnalyticsSchema,
  ProgramAnalyticsParamsSchema,
} from '../../contracts';

const tags = ['program analytics'];

export const programSchema = {
  tags,
  summary: 'Completion, drop-off, skill gaps, certificates and XP of a training program',
  params: ProgramAnalyticsParamsSchema,
  response: { 200: CohortAnalyticsSchema, ...COMMON_ERRORS },
};
export const batchSchema = {
  tags,
  summary: 'The same for one batch (its trainers and the college administrators)',
  params: BatchAnalyticsParamsSchema,
  response: { 200: CohortAnalyticsSchema, ...COMMON_ERRORS },
};
