import type { HandlerMap } from '../../core/handlers';

// No jobs of its own: the placement profile is written by the skills rollup (skills.rollup, migration 0093) and recommendations are
// computed when they are read.
export function createRecommendationsHandlers(): HandlerMap {
  return {};
}
