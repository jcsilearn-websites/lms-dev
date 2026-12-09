import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  SecurityAttemptBodySchema,
  SecurityChallengeInputSchema,
  SecurityChallengeParamsSchema,
  SecurityChallengePatchSchema,
  SecurityFileParamsSchema,
  SecurityFlagBodySchema,
  SecurityMemberParamsSchema,
  SecurityPuzzleParamsSchema,
  SecurityRulesBodySchema,
} from '../../../contracts';
import { contextFrom } from '../../../core/context';
import { contentDisposition } from '../../../core/storage';
import type { SecurityService } from './security.service';

type Challenge = { Params: Static<typeof SecurityChallengeParamsSchema> };

/** headers of a download: an attachment, private, never stored, a deterministic ETag; 304 when the client still has it */
function download(
  request: FastifyRequest,
  reply: FastifyReply,
  etag: string,
  name: string,
  type: string,
): boolean {
  void reply
    .header('etag', etag)
    .header('cache-control', 'private, no-store')
    .header('x-content-type-options', 'nosniff')
    .header('content-type', type)
    .header('content-disposition', contentDisposition(name, false));
  if (request.headers['if-none-match'] === etag) {
    void reply.code(304).send();
    return true;
  }
  return false;
}

export function createSecurityController(deps: { securityService: SecurityService }) {
  const { securityService: svc } = deps;
  return {
    rules: async (request: FastifyRequest) => svc.rules(contextFrom(request)),
    acceptRules: async (
      request: FastifyRequest<{ Body: Static<typeof SecurityRulesBodySchema> }>,
    ) => svc.acceptRules(contextFrom(request), request.body.version),
    list: async (request: FastifyRequest) => svc.list(contextFrom(request)),
    detail: async (request: FastifyRequest<Challenge>) =>
      svc.detail(contextFrom(request), request.params.challengeId),
    file: async (
      request: FastifyRequest<{ Params: Static<typeof SecurityFileParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      const f = await svc.file(
        contextFrom(request),
        request.params.challengeId,
        request.params.name,
      );
      if (download(request, reply, f.etag, f.name, f.contentType)) return reply;
      return reply.send(f.content);
    },
    zip: async (request: FastifyRequest<Challenge>, reply: FastifyReply) => {
      const z = await svc.zip(contextFrom(request), request.params.challengeId);
      if (download(request, reply, z.etag, z.name, 'application/zip')) {
        z.stream.destroy();
        return reply;
      }
      return reply.send(z.stream);
    },
    attempt: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof SecurityAttemptBodySchema> }>,
    ) => svc.attempt(contextFrom(request), request.params.challengeId, request.body),
    attempts: async (request: FastifyRequest<Challenge>) =>
      svc.attempts(contextFrom(request), request.params.challengeId),
    flag: async (
      request: FastifyRequest<{
        Params: Static<typeof SecurityPuzzleParamsSchema>;
        Body: Static<typeof SecurityFlagBodySchema>;
      }>,
    ) =>
      svc.flag(
        contextFrom(request),
        request.params.challengeId,
        request.params.puzzleId,
        request.body.flag,
      ),
    leaderboard: async (request: FastifyRequest<Challenge>) =>
      svc.leaderboard(contextFrom(request), request.params.challengeId),

    managedList: async (request: FastifyRequest) => svc.managedList(contextFrom(request)),
    install: async (
      request: FastifyRequest<{ Body: Static<typeof SecurityChallengeInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await svc.install(contextFrom(request), request.body.key)),
    patch: async (
      request: FastifyRequest<Challenge & { Body: Static<typeof SecurityChallengePatchSchema> }>,
    ) => svc.patch(contextFrom(request), request.params.challengeId, request.body),
    answerKey: async (
      request: FastifyRequest<{ Params: Static<typeof SecurityMemberParamsSchema> }>,
    ) => svc.answerKey(contextFrom(request), request.params.challengeId, request.params.memberId),
  };
}
export type SecurityController = ReturnType<typeof createSecurityController>;
