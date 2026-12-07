import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { RecommendationsController } from './recommendations.controller';
import * as s from './recommendations.schemas';

export function createRecommendationsRoutes(deps: {
  recommendationsController: RecommendationsController;
}): FastifyPluginAsyncTypebox {
  const { recommendationsController: c } = deps;
  return async (app) => {
    app.put(
      '/training-programs/:programId/placement',
      { config: { permission: 'training.manage' }, schema: s.placementSchema },
      c.placement,
    );
    app.get(
      '/me/programs/:programId/recommendations',
      { config: { authenticated: true }, schema: s.mineSchema },
      c.mine,
    );
    app.get(
      '/recommendations/settings',
      { config: { permission: 'reward.manage' }, schema: s.getSettingsSchema },
      c.getSettings,
    );
    app.patch(
      '/recommendations/settings',
      { config: { permission: 'reward.manage' }, schema: s.patchSettingsSchema },
      c.patchSettings,
    );
  };
}
