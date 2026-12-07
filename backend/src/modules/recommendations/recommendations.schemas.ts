import {
  COMMON_ERRORS,
  PlacementInputSchema,
  PlacementParamsSchema,
  PlacementSchema,
  RecommendationSettingsSchema,
  RecommendationsSchema,
  UpdateRecommendationSettingsSchema,
} from '../../contracts';

const tags = ['recommendations'];

export const placementSchema = {
  tags,
  summary: "Name (or remove) the program's placement test",
  params: PlacementParamsSchema,
  body: PlacementInputSchema,
  response: { 200: PlacementSchema, ...COMMON_ERRORS },
};
export const mineSchema = {
  tags,
  summary: 'My skill gaps in a program and what to do next, with the reason',
  params: PlacementParamsSchema,
  response: { 200: RecommendationsSchema, ...COMMON_ERRORS },
};
export const getSettingsSchema = {
  tags,
  summary: 'The recommendation rules of the college',
  response: { 200: RecommendationSettingsSchema, ...COMMON_ERRORS },
};
export const patchSettingsSchema = {
  tags,
  summary: 'Change the recommendation rules',
  body: UpdateRecommendationSettingsSchema,
  response: { 200: RecommendationSettingsSchema, ...COMMON_ERRORS },
};
