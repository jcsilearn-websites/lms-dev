import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { AilabProgressController } from './progress.controller';
import * as s from './progress.schemas';

// Step 16 part 4b (ADR 0036): reads only. The service checks the college switch; the statements are bounded aggregates (no list of members).
export function createAilabProgressRoutes(deps: {
  ailabProgressController: AilabProgressController;
}): FastifyPluginAsyncTypebox {
  const { ailabProgressController: c } = deps;
  return async (app) => {
    app.get(
      '/ailab/progress',
      { config: { permission: 'ailab.use' }, schema: s.mineSchema },
      c.mine,
    );
    app.get(
      '/ailab/manage/summary',
      { config: { permission: 'ailab.manage' }, schema: s.summarySchema },
      c.summary,
    );
  };
}
