import type { FastifyRequest } from 'fastify';
import { contextFrom } from '../../core/context';
import type { CurriculumService } from './curriculum.service';

export function createCurriculumController(deps: { curriculumService: CurriculumService }) {
  const { curriculumService: s } = deps;
  return {
    myPath: (request: FastifyRequest) => s.myPath(contextFrom(request)),
    view: (request: FastifyRequest) => s.view(contextFrom(request)),
  };
}
export type CurriculumController = ReturnType<typeof createCurriculumController>;
