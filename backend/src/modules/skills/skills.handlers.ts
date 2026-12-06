import type { HandlerMap } from '../../core/handlers';
import type { SkillsService } from './skills.service';

// Background jobs of this module. skills.rollup is a scheduled system job (one per time slot across all workers): it recomputes only
// what the change marks say changed, in bounded batches, and is safe to run twice (ADR 0028).
export function createSkillsHandlers(deps: {
  skillsService: SkillsService;
  refresh: { everyMs: number };
}): HandlerMap {
  const { skillsService, refresh } = deps;
  return {
    'skills.rollup': {
      everyMs: refresh.everyMs,
      run: async (_payload, ctx) => {
        const r = await skillsService.refreshRollups({ signal: ctx.signal });
        return { tenants: r.tenants, batches: r.batches, remaining: r.remaining };
      },
    },
  };
}
