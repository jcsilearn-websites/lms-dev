import { COMMON_ERRORS, ProgressSchema, SummarySchema } from '../../../contracts';

const tags = ['ailab'];

export const mineSchema = {
  tags,
  summary: 'My lab progress in the four domains (a LAB level, not a certificate)',
  response: { 200: ProgressSchema, ...COMMON_ERRORS },
};
export const summarySchema = {
  tags,
  summary:
    'Staff summary: members per level and score per domain, no names; under 5 members only a head count',
  response: { 200: SummarySchema, ...COMMON_ERRORS },
};
