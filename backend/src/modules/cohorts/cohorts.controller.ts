import type { Static } from '@sinclair/typebox';
import type { FastifyRequest } from 'fastify';
import type { BatchAnalyticsParamsSchema, ProgramAnalyticsParamsSchema } from '../../contracts';
import { contextFrom } from '../../core/context';
import type { CohortsService } from './cohorts.service';

export function createCohortsController(deps: { cohortsService: CohortsService }) {
  const { cohortsService: svc } = deps;
  return {
    program: async (
      request: FastifyRequest<{ Params: Static<typeof ProgramAnalyticsParamsSchema> }>,
    ) => svc.program(contextFrom(request), request.params.programId),
    batch: async (request: FastifyRequest<{ Params: Static<typeof BatchAnalyticsParamsSchema> }>) =>
      svc.batch(contextFrom(request), request.params.batchId),
  };
}
export type CohortsController = ReturnType<typeof createCohortsController>;
