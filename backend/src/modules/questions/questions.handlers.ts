import type { HandlerMap } from '../../core/handlers';
import { BULK_QUEUE, type QuestionBulkService } from './questions.bulk.service';
import type { QuestionsService } from './questions.service';

// Background-job handlers for this module, run by the worker. They call the module's service only.
export function createQuestionsHandlers(deps: {
  questionsService: QuestionsService;
  questionBulkService: QuestionBulkService;
  purge: { everyMs: number };
}): HandlerMap {
  const { questionsService, questionBulkService, purge } = deps;
  return {
    // Checks an uploaded file, or creates the questions of a confirmed one.
    [BULK_QUEUE]: {
      run: async (payload, ctx) => {
        const { importId } = payload as { importId: string };
        const r = await questionBulkService.process(ctx.tenantId as string, importId, ctx);
        return { [r.status]: 1 };
      },
    },
    'questions.purge_bulk_imports': {
      everyMs: purge.everyMs,
      run: async () => ({ filesRemoved: await questionBulkService.purge() }),
    },
    // A CSV import that was uploaded and never confirmed is thrown away after a day.
    'questions.purge_imports': {
      everyMs: purge.everyMs,
      run: async () => ({ purged: await questionsService.purgeImports() }),
    },
  };
}
