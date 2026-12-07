import type { HandlerMap } from '../../core/handlers';
import type { CohortsService } from './cohorts.service';

// cohorts.refresh: scheduled system job. Each scope is rebuilt whole in the database (running it twice changes nothing) and the
// oldest come first, so an interrupted pass resumes where it stopped.
export function createCohortsHandlers(deps: {
  cohortsService: CohortsService;
  refresh: { everyMs: number };
}): HandlerMap {
  const { cohortsService, refresh } = deps;
  return {
    'cohorts.refresh': {
      everyMs: refresh.everyMs,
      run: async (_payload, ctx) => cohortsService.refresh({ signal: ctx.signal }),
    },
  };
}
