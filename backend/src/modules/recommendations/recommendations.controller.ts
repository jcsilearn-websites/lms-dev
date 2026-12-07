import type { Static } from '@sinclair/typebox';
import type { FastifyRequest } from 'fastify';
import type {
  PlacementInputSchema,
  PlacementParamsSchema,
  UpdateRecommendationSettingsSchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { RecommendationsService } from './recommendations.service';

export function createRecommendationsController(deps: {
  recommendationsService: RecommendationsService;
}) {
  const { recommendationsService: svc } = deps;
  return {
    placement: async (
      request: FastifyRequest<{
        Params: Static<typeof PlacementParamsSchema>;
        Body: Static<typeof PlacementInputSchema>;
      }>,
    ) => svc.setPlacement(contextFrom(request), request.params.programId, request.body.itemId),
    mine: async (request: FastifyRequest<{ Params: Static<typeof PlacementParamsSchema> }>) =>
      svc.mine(contextFrom(request), request.params.programId),
    getSettings: async (request: FastifyRequest) => svc.getSettings(contextFrom(request)),
    patchSettings: async (
      request: FastifyRequest<{ Body: Static<typeof UpdateRecommendationSettingsSchema> }>,
    ) => svc.updateSettings(contextFrom(request), request.body),
  };
}
export type RecommendationsController = ReturnType<typeof createRecommendationsController>;
