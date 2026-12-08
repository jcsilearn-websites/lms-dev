import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { RecordingsController } from './recordings.controller';
import * as s from './recordings.schemas';

// URL + method + TypeBox schemas + route declaration only. The database functions decide who takes part and what they may do.
const take = { permission: 'submission.create', scope: 'offering' } as const;
const A = '/offerings/:id/attempts/:attemptId/recordings';

export function createRecordingsRoutes(deps: {
  recordingsController: RecordingsController;
}): FastifyPluginAsyncTypebox {
  const { recordingsController: c } = deps;
  return async (app) => {
    app.get(
      '/recordings/status',
      { config: { permission: 'privacy.erasure.approve' }, schema: s.statusRouteSchema },
      c.status,
    );
    app.post(
      A,
      // per SESSION (a college lab shares one address); the database also caps a learner per hour and per question
      {
        config: { ...take, rateLimit: { max: 20, timeWindow: '1 minute' } },
        schema: s.beginRouteSchema,
      },
      c.begin,
    );
    app.post(
      `${A}/:recordingId/confirm`,
      {
        config: { ...take, rateLimit: { max: 30, timeWindow: '1 minute' } },
        schema: s.confirmRouteSchema,
      },
      c.confirm,
    );
    app.get(
      '/offerings/:id/recordings/:recordingId',
      {
        config: {
          permission: 'content.view',
          scope: 'offering',
          rateLimit: { max: 120, timeWindow: '1 minute' },
        },
        schema: s.linkRouteSchema,
      },
      c.link,
    );
  };
}
