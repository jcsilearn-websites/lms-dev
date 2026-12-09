import type { HandlerMap } from '../../core/handlers';
import type { AilabService } from './ailab.service';
import { PROMPT_RUN_QUEUE, type PromptService } from './prompt/prompt.service';

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 'ailab.purge' (scheduled): expired cache entries, the call log and the kept questions after 30 days, old budget rows, old staff try-runs.
// 'ailab.prompt_run': one Prompt Arena run, machine graded (ADR 0033). 'ailab.prompt_sweep' (scheduled): runs whose worker is gone.
export function createAilabHandlers(deps: {
  ailabService: AilabService;
  promptService: PromptService;
  purge: { everyMs: number };
  promptSweep?: { everyMs: number };
}): HandlerMap {
  return {
    'ailab.purge': {
      everyMs: deps.purge.everyMs,
      run: async () => ({ deleted: await deps.ailabService.purge() }),
    },
    [PROMPT_RUN_QUEUE]: {
      run: async (payload, ctx) => {
        const runId = (payload as { runId?: unknown } | null)?.runId;
        if (!ctx.tenantId || typeof runId !== 'string' || !RUN_ID.test(runId))
          throw new Error('ailab.prompt_run needs a college and a run id');
        return deps.promptService.processRun(ctx.tenantId, runId, ctx.signal);
      },
    },
    'ailab.prompt_sweep': {
      everyMs: deps.promptSweep?.everyMs ?? 60_000,
      run: async () => ({ swept: await deps.promptService.sweep() }),
    },
  };
}
