import type { HandlerMap } from '../../core/handlers';
import type { ProgramsService } from './programs.service';

// programs.evaluate_batch: evaluates every active learner of one batch in chunks. Idempotent: an evaluation of unchanged data writes nothing,
// and the evaluator takes a per-learner lock, so a retry or a second run is harmless.
export function createProgramsHandlers(deps: { programsService: ProgramsService }): HandlerMap {
  const { programsService } = deps;
  return {
    'programs.evaluate_batch': {
      run: async (payload, ctx) => {
        const { batchId } = payload as { batchId: string };
        if (!ctx.tenantId) throw new Error('programs.evaluate_batch needs a tenant');
        const r = await programsService.evaluateBatch(ctx.tenantId, batchId, {
          signal: ctx.signal,
        });
        return { evaluated: r.evaluated, changed: r.changed };
      },
    },
  };
}
