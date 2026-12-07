import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { CohortsController } from './cohorts.controller';
import * as s from './cohorts.schemas';

export function createCohortsRoutes(deps: {
  cohortsController: CohortsController;
}): FastifyPluginAsyncTypebox {
  const { cohortsController: c } = deps;
  return async (app) => {
    app.get(
      '/training-programs/:programId/analytics',
      { config: { permission: 'training.read' }, schema: s.programSchema },
      c.program,
    );
    // a trainer holds no account permission: the service checks the batch's trainers (or training.read)
    app.get(
      '/training-batches/:batchId/analytics',
      { config: { authenticated: true }, schema: s.batchSchema },
      c.batch,
    );
  };
}
