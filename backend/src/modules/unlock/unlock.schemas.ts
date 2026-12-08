import {
  COMMON_ERRORS,
  UnlockOfferingParamsSchema,
  UnlockOverrideInputSchema,
  UnlockOverrideListSchema,
  UnlockOverrideParamsSchema,
  UnlockOverrideSchema,
  UnlockRuleInputSchema,
  UnlockRuleListSchema,
  UnlockRuleParamsSchema,
  UnlockRuleSchema,
} from '../../contracts';

const tags = ['unlock'];
export const listRulesSchema = {
  tags,
  summary: 'The unlock rules of an offering',
  params: UnlockOfferingParamsSchema,
  response: { 200: UnlockRuleListSchema, ...COMMON_ERRORS },
};
export const createRuleSchema = {
  tags,
  summary:
    'Add an unlock rule to a module or item (after a prerequisite, after a score, on a date)',
  params: UnlockOfferingParamsSchema,
  body: UnlockRuleInputSchema,
  response: { 201: UnlockRuleSchema, ...COMMON_ERRORS },
};
export const deleteRuleSchema = {
  tags,
  summary: 'Remove an unlock rule',
  params: UnlockRuleParamsSchema,
  response: { 204: { type: 'null' }, ...COMMON_ERRORS },
};
export const listOverridesSchema = {
  tags,
  summary: 'The unlock overrides of an offering',
  params: UnlockOfferingParamsSchema,
  response: { 200: UnlockOverrideListSchema, ...COMMON_ERRORS },
};
export const grantOverrideSchema = {
  tags,
  summary: 'Open a locked module or item for ONE learner, with a reason (audited)',
  params: UnlockOfferingParamsSchema,
  body: UnlockOverrideInputSchema,
  response: { 201: UnlockOverrideSchema, ...COMMON_ERRORS },
};
export const revokeOverrideSchema = {
  tags,
  summary: 'Revoke an override (it stays on record)',
  params: UnlockOverrideParamsSchema,
  response: { 200: UnlockOverrideSchema, ...COMMON_ERRORS },
};
