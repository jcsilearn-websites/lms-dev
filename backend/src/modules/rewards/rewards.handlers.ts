import type { HandlerMap } from '../../core/handlers';
import type { RewardsService } from './rewards.service';

// Background jobs of this module, scheduled system jobs (one per time slot across all workers). Both are safe to run twice and to be
// interrupted: awarding is keyed by (learner, source type, source id), a board is rebuilt whole under its own lock (ADR 0030).
export function createRewardsHandlers(deps: {
  rewardsService: RewardsService;
  refresh: { everyMs: number };
}): HandlerMap {
  const { rewardsService, refresh } = deps;
  return {
    'rewards.award': {
      everyMs: refresh.everyMs,
      run: async (_payload, ctx) => rewardsService.award({ signal: ctx.signal }),
    },
    'leaderboards.refresh': {
      everyMs: refresh.everyMs,
      run: async (_payload, ctx) => rewardsService.refreshBoards({ signal: ctx.signal }),
    },
  };
}
