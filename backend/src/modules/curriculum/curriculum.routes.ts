import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { CurriculumController } from './curriculum.controller';
import * as s from './curriculum.schemas';

export function createCurriculumRoutes(deps: {
  curriculumController: CurriculumController;
}): FastifyPluginAsyncTypebox {
  const { curriculumController: c } = deps;
  return async (app) => {
    app.get(
      '/curriculum/path',
      { config: { permission: 'ailab.use' }, schema: s.myPathSchema },
      c.myPath,
    );
    app.get(
      '/curriculum/manage',
      { config: { permission: 'training.manage' }, schema: s.viewSchema },
      c.view,
    );
  };
}
