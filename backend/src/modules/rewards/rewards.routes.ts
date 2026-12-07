import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { RewardsController } from './rewards.controller';
import * as s from './rewards.schemas';

// A learner's own XP, boards and preference need only a session; the service finds the membership from the session, never from the
// request. The rules and badges are the college's (reward.manage).
const own = { authenticated: true } as const;
const manage = { permission: 'reward.manage' } as const;

export function createRewardsRoutes(deps: {
  rewardsController: RewardsController;
}): FastifyPluginAsyncTypebox {
  const { rewardsController: c } = deps;
  return async (app) => {
    app.get('/me/rewards', { config: own, schema: s.myRewardsSchema }, c.myRewards);
    app.get('/me/rewards/ledger', { config: own, schema: s.myLedgerSchema }, c.myLedger);
    app.get('/badges', { config: manage, schema: s.listBadgesSchema }, c.listBadges);
    app.post('/badges', { config: manage, schema: s.createBadgeSchema }, c.createBadge);
    app.patch('/badges/:badgeId', { config: manage, schema: s.patchBadgeSchema }, c.patchBadge);
    app.get('/rewards/settings', { config: manage, schema: s.getSettingsSchema }, c.getSettings);
    app.patch(
      '/rewards/settings',
      { config: manage, schema: s.patchSettingsSchema },
      c.patchSettings,
    );
    app.get('/me/leaderboards', { config: own, schema: s.myBoardsSchema }, c.myBoards);
    app.get('/leaderboards/:kind/:boardId', { config: own, schema: s.boardSchema }, c.board);
    app.get(
      '/me/leaderboard-preference',
      { config: own, schema: s.getPreferenceSchema },
      c.getPreference,
    );
    app.put(
      '/me/leaderboard-preference',
      { config: own, schema: s.setPreferenceSchema },
      c.setPreference,
    );
  };
}
