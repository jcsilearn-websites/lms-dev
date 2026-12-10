import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { rejectUnstorableText } from '../../../core/unstorable-text';
import type { SecurityController } from './security.controller';
import * as s from './security.schemas';

// The Security Lab, step 16 part 4 (ADR 0035). Every route needs a permission, the college's switch and (the learner ones) the accepted
// rules of engagement; the service checks the last two. A route that writes or guesses has the strict tier (per address, shared store).
const use = { permission: 'ailab.use' } as const;
const manage = { permission: 'ailab.manage' } as const;
const posts = { permission: 'ailab.use', strictRateLimit: { max: 600, windowMs: 60_000 } } as const;

export function createAilabSecurityRoutes(deps: {
  securityController: SecurityController;
}): FastifyPluginAsyncTypebox {
  const { securityController: c } = deps;
  return async (app) => {
    app.addHook('preValidation', rejectUnstorableText);
    app.get('/ailab/security/rules', { config: use, schema: s.rulesSchema }, c.rules);
    app.post('/ailab/security/rules', { config: use, schema: s.acceptRulesSchema }, c.acceptRules);

    app.get('/ailab/security/challenges', { config: use, schema: s.listSchema }, c.list);
    app.get(
      '/ailab/security/challenges/:challengeId',
      { config: use, schema: s.detailSchema },
      c.detail,
    );
    app.get(
      '/ailab/security/challenges/:challengeId/files.zip',
      { config: use, schema: s.zipSchema },
      c.zip,
    );
    app.get(
      '/ailab/security/challenges/:challengeId/files/:name',
      { config: use, schema: s.fileSchema },
      c.file,
    );
    app.post(
      '/ailab/security/challenges/:challengeId/attempts',
      { config: posts, schema: s.attemptSchema },
      c.attempt,
    );
    app.get(
      '/ailab/security/challenges/:challengeId/attempts',
      { config: use, schema: s.attemptsSchema },
      c.attempts,
    );
    app.post(
      '/ailab/security/challenges/:challengeId/flags/:puzzleId',
      { config: posts, schema: s.flagSchema },
      c.flag,
    );
    app.get(
      '/ailab/security/challenges/:challengeId/leaderboard',
      { config: use, schema: s.leaderboardSchema },
      c.leaderboard,
    );

    app.get(
      '/ailab/manage/security/challenges',
      { config: manage, schema: s.managedListSchema },
      c.managedList,
    );
    app.post(
      '/ailab/manage/security/challenges',
      { config: manage, schema: s.installSchema },
      c.install,
    );
    app.patch(
      '/ailab/manage/security/challenges/:challengeId',
      { config: manage, schema: s.patchSchema },
      c.patch,
    );
    app.get(
      '/ailab/manage/security/challenges/:challengeId/members/:memberId/answer-key',
      { config: manage, schema: s.answerKeySchema },
      c.answerKey,
    );
  };
}
