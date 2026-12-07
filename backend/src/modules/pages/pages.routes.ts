import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { PagesController } from './pages.controller';
import * as s from './pages.schemas';

export function createPagesRoutes(deps: {
  pagesController: PagesController;
}): FastifyPluginAsyncTypebox {
  const { pagesController: c } = deps;
  return async (app) => {
    app.get(
      '/offerings/:id/items/:itemId/page',
      { config: { permission: 'content.view', scope: 'offering' }, schema: s.itemPageRouteSchema },
      c.itemPage,
    );
  };
}
