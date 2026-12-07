import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  BadgeInputSchema,
  BadgeParamsSchema,
  BadgePatchSchema,
  BoardParamsSchema,
  BoardQuerySchema,
  LeaderboardPreferenceSchema,
  TrainingPageQuerySchema,
  UpdateRewardSettingsSchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { RewardsService } from './rewards.service';

export function createRewardsController(deps: { rewardsService: RewardsService }) {
  const { rewardsService: svc } = deps;
  return {
    myRewards: async (request: FastifyRequest) => svc.myRewards(contextFrom(request)),
    myLedger: async (
      request: FastifyRequest<{ Querystring: Static<typeof TrainingPageQuerySchema> }>,
    ) => svc.myLedger(contextFrom(request), request.query),
    listBadges: async (request: FastifyRequest) => svc.listBadges(contextFrom(request)),
    createBadge: async (
      request: FastifyRequest<{ Body: Static<typeof BadgeInputSchema> }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await svc.createBadge(contextFrom(request), request.body)),
    patchBadge: async (
      request: FastifyRequest<{
        Params: Static<typeof BadgeParamsSchema>;
        Body: Static<typeof BadgePatchSchema>;
      }>,
    ) => svc.patchBadge(contextFrom(request), request.params.badgeId, request.body),
    getSettings: async (request: FastifyRequest) => svc.getSettings(contextFrom(request)),
    patchSettings: async (
      request: FastifyRequest<{ Body: Static<typeof UpdateRewardSettingsSchema> }>,
    ) => svc.updateSettings(contextFrom(request), request.body),
    myBoards: async (request: FastifyRequest) => svc.myBoards(contextFrom(request)),
    board: async (
      request: FastifyRequest<{
        Params: Static<typeof BoardParamsSchema>;
        Querystring: Static<typeof BoardQuerySchema>;
      }>,
    ) =>
      svc.board(contextFrom(request), request.params.kind, request.params.boardId, request.query),
    getPreference: async (request: FastifyRequest) => svc.preference(contextFrom(request)),
    setPreference: async (
      request: FastifyRequest<{ Body: Static<typeof LeaderboardPreferenceSchema> }>,
    ) => svc.setPreference(contextFrom(request), request.body.showName),
  };
}
export type RewardsController = ReturnType<typeof createRewardsController>;
