import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  UnlockOfferingParamsSchema,
  UnlockOverrideInputSchema,
  UnlockOverrideParamsSchema,
  UnlockRuleInputSchema,
  UnlockRuleParamsSchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { UnlockService } from './unlock.service';

const as = <T>(v: unknown) => v as T;
type O = { Params: Static<typeof UnlockOfferingParamsSchema> };

export function createUnlockController(deps: { unlockService: UnlockService }) {
  const { unlockService: svc } = deps;
  return {
    listRules: async (request: FastifyRequest<O>) =>
      as<never>(await svc.listRules(contextFrom(request), request.params.id)),
    createRule: async (
      request: FastifyRequest<O & { Body: Static<typeof UnlockRuleInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(
          as<never>(await svc.createRule(contextFrom(request), request.params.id, request.body)),
        ),
    deleteRule: async (
      request: FastifyRequest<{ Params: Static<typeof UnlockRuleParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      await svc.deleteRule(contextFrom(request), request.params.id, request.params.ruleId);
      return reply.code(204).send();
    },
    listOverrides: async (request: FastifyRequest<O>) =>
      as<never>(await svc.listOverrides(contextFrom(request), request.params.id)),
    grantOverride: async (
      request: FastifyRequest<O & { Body: Static<typeof UnlockOverrideInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(
          as<never>(await svc.grantOverride(contextFrom(request), request.params.id, request.body)),
        ),
    revokeOverride: async (
      request: FastifyRequest<{ Params: Static<typeof UnlockOverrideParamsSchema> }>,
    ) =>
      as<never>(
        await svc.revokeOverride(
          contextFrom(request),
          request.params.id,
          request.params.overrideId,
        ),
      ),
  };
}
export type UnlockController = ReturnType<typeof createUnlockController>;
