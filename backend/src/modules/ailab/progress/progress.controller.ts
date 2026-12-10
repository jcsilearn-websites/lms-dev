import type { FastifyRequest } from 'fastify';
import { contextFrom } from '../../../core/context';
import type { AilabProgressService } from './progress.service';

export function createAilabProgressController(deps: {
  ailabProgressService: AilabProgressService;
}) {
  const { ailabProgressService: svc } = deps;
  return {
    mine: async (request: FastifyRequest) => svc.mine(contextFrom(request)),
    summary: async (request: FastifyRequest) => svc.summary(contextFrom(request)),
  };
}
export type AilabProgressController = ReturnType<typeof createAilabProgressController>;
