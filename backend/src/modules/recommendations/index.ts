// Public interface of the recommendations module: the ONLY file others may import.
export {
  createRecommendationsController,
  type RecommendationsController,
} from './recommendations.controller';
export * from './recommendations.errors';
export { createRecommendationsHandlers } from './recommendations.handlers';
export {
  createRecommendationsRepository,
  type RecommendationsRepository,
} from './recommendations.repository';
export { createRecommendationsRoutes } from './recommendations.routes';
export {
  createRecommendationsService,
  type RecommendationsService,
} from './recommendations.service';
