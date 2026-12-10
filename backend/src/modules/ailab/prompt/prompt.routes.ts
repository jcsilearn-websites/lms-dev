import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { rejectUnstorableText } from '../../../core/unstorable-text';
import type { PromptController } from './prompt.controller';
import * as s from './prompt.schemas';

// The Prompt Arena (ADR 0033). Every route needs a permission AND (in the service) the college's switch. Starting a run reserves a whole run's
// model calls: it has the strict tier (per address, shared store), a per-member burst limit in the service, a cooldown and the daily budget.
const use = { permission: 'ailab.use' } as const;
const manage = { permission: 'ailab.manage' } as const;
const starts = {
  permission: 'ailab.use',
  strictRateLimit: { max: 600, windowMs: 60_000 },
} as const;
const tries = {
  permission: 'ailab.manage',
  strictRateLimit: { max: 600, windowMs: 60_000 },
} as const;

export function createAilabPromptRoutes(deps: {
  promptController: PromptController;
}): FastifyPluginAsyncTypebox {
  const { promptController: c } = deps;
  return async (app) => {
    app.addHook('preValidation', rejectUnstorableText);
    app.get('/ailab/prompt/challenges', { config: use, schema: s.listChallengesSchema }, c.list);
    app.get(
      '/ailab/prompt/challenges/:challengeId',
      { config: use, schema: s.getChallengeSchema },
      c.get,
    );
    app.get(
      '/ailab/prompt/challenges/:challengeId/leaderboard',
      { config: use, schema: s.leaderboardSchema },
      c.leaderboard,
    );
    app.post(
      '/ailab/prompt/challenges/:challengeId/runs',
      { config: starts, schema: s.startRunSchema },
      c.startRun,
    );
    app.get(
      '/ailab/prompt/challenges/:challengeId/runs',
      { config: use, schema: s.historySchema },
      c.history,
    );
    app.get('/ailab/prompt/runs/:runId', { config: use, schema: s.getRunSchema }, c.getRun);

    app.get(
      '/ailab/manage/prompt/challenges',
      { config: manage, schema: s.managedListSchema },
      c.managedList,
    );
    app.post(
      '/ailab/manage/prompt/challenges',
      { config: manage, schema: s.createChallengeSchema },
      c.createChallenge,
    );
    app.get(
      '/ailab/manage/prompt/challenges/:challengeId',
      { config: manage, schema: s.managedDetailSchema },
      c.managedDetail,
    );
    app.post(
      '/ailab/manage/prompt/challenges/:challengeId/duplicate',
      { config: manage, schema: s.duplicateChallengeSchema },
      c.duplicateChallenge,
    );
    app.patch(
      '/ailab/manage/prompt/challenges/:challengeId',
      { config: manage, schema: s.patchChallengeSchema },
      c.patchChallenge,
    );
    app.delete(
      '/ailab/manage/prompt/challenges/:challengeId',
      { config: manage, schema: s.deleteChallengeSchema },
      c.deleteChallenge,
    );
    app.post(
      '/ailab/manage/prompt/challenges/:challengeId/cases',
      { config: manage, schema: s.createCaseSchema },
      c.createCase,
    );
    app.patch(
      '/ailab/manage/prompt/cases/:caseId',
      { config: manage, schema: s.patchCaseSchema },
      c.patchCase,
    );
    app.delete(
      '/ailab/manage/prompt/cases/:caseId',
      { config: manage, schema: s.deleteCaseSchema },
      c.deleteCase,
    );
    app.post(
      '/ailab/manage/prompt/challenges/:challengeId/try',
      { config: tries, schema: s.tryReferenceSchema },
      c.tryReference,
    );
  };
}
