import type { HandlerMap } from '../../core/handlers';
import type { RecordingsService } from './recordings.service';

// Run by the worker: removes the objects of erased, refused and abandoned recordings.
export function createRecordingsHandlers(deps: {
  recordingsService: RecordingsService;
  sweep: { everyMs: number };
}): HandlerMap {
  return {
    'recordings.sweep': {
      everyMs: deps.sweep.everyMs,
      run: async (_payload, ctx) => ({ removed: await deps.recordingsService.sweep(ctx.signal) }),
    },
  };
}
