import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  PromptCaseInputSchema,
  PromptCaseParamsSchema,
  PromptCasePatchSchema,
  PromptChallengeInputSchema,
  PromptChallengeParamsSchema,
  PromptChallengePatchSchema,
  PromptRunBodySchema,
  PromptRunHistoryQuerySchema,
  PromptRunParamsSchema,
} from '../../../contracts';
import { contextFrom } from '../../../core/context';
import type { PromptService } from './prompt.service';

type Challenge = { Params: Static<typeof PromptChallengeParamsSchema> };
type Case = { Params: Static<typeof PromptCaseParamsSchema> };

export function createPromptController(deps: { promptService: PromptService }) {
  const { promptService: svc } = deps;
  return {
    list: async (request: FastifyRequest) => svc.listChallenges(contextFrom(request)),
    get: async (request: FastifyRequest<Challenge>) =>
      svc.getChallenge(contextFrom(request), request.params.challengeId),
    leaderboard: async (request: FastifyRequest<Challenge>) =>
      svc.leaderboard(contextFrom(request), request.params.challengeId),
    startRun: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof PromptRunBodySchema> }>,
      reply: FastifyReply,
    ) => {
      const r = await svc.startRun(contextFrom(request), request.params.challengeId, request.body);
      return reply.code(202).send(r);
    },
    /** 304 when the client's ETag still matches: polling a run that has not moved costs the statement and no body */
    getRun: async (
      request: FastifyRequest<{ Params: Static<typeof PromptRunParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      const r = await svc.runDetail(contextFrom(request), request.params.runId);
      void reply.header('etag', r.etag).header('cache-control', 'private, no-cache');
      if (request.headers['if-none-match'] === r.etag) return reply.code(304).send();
      return r.body;
    },
    history: async (
      request: FastifyRequest<
        Challenge & { Querystring: Static<typeof PromptRunHistoryQuerySchema> }
      >,
    ) => svc.history(contextFrom(request), request.params.challengeId, request.query),

    managedList: async (request: FastifyRequest) => svc.managedList(contextFrom(request)),
    managedDetail: async (request: FastifyRequest<Challenge>) =>
      svc.managedDetail(contextFrom(request), request.params.challengeId),
    createChallenge: async (
      request: FastifyRequest<{ Body: Static<typeof PromptChallengeInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await svc.createChallenge(contextFrom(request), request.body)),
    duplicateChallenge: async (request: FastifyRequest<Challenge>, reply: FastifyReply) =>
      reply
        .code(201)
        .send(await svc.duplicateChallenge(contextFrom(request), request.params.challengeId)),
    patchChallenge: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof PromptChallengePatchSchema> }>,
    ) => svc.patchChallenge(contextFrom(request), request.params.challengeId, request.body),
    deleteChallenge: async (request: FastifyRequest<Challenge>, reply: FastifyReply) => {
      await svc.deleteChallenge(contextFrom(request), request.params.challengeId);
      return reply.code(204).send();
    },
    createCase: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof PromptCaseInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(await svc.createCase(contextFrom(request), request.params.challengeId, request.body)),
    patchCase: async (
      request: FastifyRequest<Case & { Body: Static<typeof PromptCasePatchSchema> }>,
    ) => svc.patchCase(contextFrom(request), request.params.caseId, request.body),
    deleteCase: async (request: FastifyRequest<Case>, reply: FastifyReply) => {
      await svc.deleteCase(contextFrom(request), request.params.caseId);
      return reply.code(204).send();
    },
    tryReference: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof PromptRunBodySchema> }>,
      reply: FastifyReply,
    ) => {
      const r = await svc.tryReference(
        contextFrom(request),
        request.params.challengeId,
        request.body,
      );
      return reply.code(202).send(r);
    },
  };
}
export type PromptController = ReturnType<typeof createPromptController>;
