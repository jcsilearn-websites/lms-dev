import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  SkillInputSchema,
  SkillListQuerySchema,
  SkillParamsSchema,
  SkillPatchSchema,
  SkillTagsInputSchema,
  SkillTagsQuerySchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { SkillsService } from './skills.service';

const as = <T>(v: unknown) => v as T;

export function createSkillsController(deps: { skillsService: SkillsService }) {
  const { skillsService: svc } = deps;
  return {
    list: async (request: FastifyRequest<{ Querystring: Static<typeof SkillListQuerySchema> }>) =>
      as<never>(await svc.list(contextFrom(request), request.query)),
    create: async (
      request: FastifyRequest<{ Body: Static<typeof SkillInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(as<never>(await svc.create(contextFrom(request), request.body))),
    defaults: async (request: FastifyRequest) =>
      as<never>(await svc.copyDefaults(contextFrom(request))),
    patch: async (
      request: FastifyRequest<{
        Params: Static<typeof SkillParamsSchema>;
        Body: Static<typeof SkillPatchSchema>;
      }>,
    ) => as<never>(await svc.patch(contextFrom(request), request.params.skillId, request.body)),
    getTags: async (
      request: FastifyRequest<{ Querystring: Static<typeof SkillTagsQuerySchema> }>,
    ) => as<never>(await svc.getTags(contextFrom(request), request.query)),
    setTags: async (request: FastifyRequest<{ Body: Static<typeof SkillTagsInputSchema> }>) =>
      as<never>(await svc.setTags(contextFrom(request), request.body)),
  };
}
export type SkillsController = ReturnType<typeof createSkillsController>;
