import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { rejectUnstorableText } from '../../../core/unstorable-text';
import type { DataController } from './data.controller';
import * as s from './data.schemas';

// Data challenges (Power BI practice) and the project inspector, step 16 part 3 (ADR 0034). Every route needs a permission AND (in the
// service) the college's switch. A route that writes or parses has the strict tier (per address, shared store).
const use = { permission: 'ailab.use' } as const;
const manage = { permission: 'ailab.manage' } as const;
const posts = { permission: 'ailab.use', strictRateLimit: { max: 600, windowMs: 60_000 } } as const;

export function createAilabDataRoutes(deps: {
  dataController: DataController;
}): FastifyPluginAsyncTypebox {
  const { dataController: c } = deps;
  return async (app) => {
    app.addHook('preValidation', rejectUnstorableText);
    app.get('/ailab/data/challenges', { config: use, schema: s.listSchema }, c.list);
    app.get(
      '/ailab/data/challenges/:challengeId',
      { config: use, schema: s.detailSchema },
      c.detail,
    );
    app.get(
      '/ailab/data/challenges/:challengeId/files.zip',
      { config: use, schema: s.zipSchema },
      c.zip,
    );
    app.get(
      '/ailab/data/challenges/:challengeId/files/:name',
      { config: use, schema: s.fileSchema },
      c.file,
    );
    app.post(
      '/ailab/data/challenges/:challengeId/attempts',
      { config: posts, schema: s.attemptSchema },
      c.attempt,
    );
    app.get(
      '/ailab/data/challenges/:challengeId/attempts',
      { config: use, schema: s.attemptsSchema },
      c.attempts,
    );
    app.get(
      '/ailab/data/challenges/:challengeId/leaderboard',
      { config: use, schema: s.leaderboardSchema },
      c.leaderboard,
    );

    app.post(
      '/ailab/data/project-check',
      { config: posts, schema: s.projectCheckSchema },
      c.projectCheck,
    );
    app.get(
      '/ailab/data/project-checks',
      { config: use, schema: s.projectChecksSchema },
      c.projectChecks,
    );

    app.get(
      '/ailab/manage/data/challenges',
      { config: manage, schema: s.managedListSchema },
      c.managedList,
    );
    app.post(
      '/ailab/manage/data/challenges',
      { config: manage, schema: s.installSchema },
      c.install,
    );
    app.patch(
      '/ailab/manage/data/challenges/:challengeId',
      { config: manage, schema: s.patchSchema },
      c.patch,
    );
    app.get(
      '/ailab/manage/data/challenges/:challengeId/members/:memberId/answer-key',
      { config: manage, schema: s.answerKeySchema },
      c.answerKey,
    );
  };
}
