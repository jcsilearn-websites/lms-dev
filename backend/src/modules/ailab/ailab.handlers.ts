import type { HandlerMap } from '../../core/handlers';
import type { AilabService } from './ailab.service';

// Scheduled system job: expired cache entries, the call log and the kept questions after 30 days, old budget rows (bounded batches).
export function createAilabHandlers(deps: {
  ailabService: AilabService;
  purge: { everyMs: number };
}): HandlerMap {
  return {
    'ailab.purge': {
      everyMs: deps.purge.everyMs,
      run: async () => ({ deleted: await deps.ailabService.purge() }),
    },
  };
}
