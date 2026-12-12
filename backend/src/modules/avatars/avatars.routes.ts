import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { AvatarsController } from './avatars.controller';
import * as s from './avatars.schemas';

export function createAvatarsRoutes(deps: {
  avatarsController: AvatarsController;
}): FastifyPluginAsyncTypebox {
  const { avatarsController: c } = deps;
  return async (app) => {
    app.get('/me/avatar', { config: { authenticated: true }, schema: s.getMineSchema }, c.mine);
    // 20 changes an hour per session: a person changes a photo a few times, a script does not
    app.put(
      '/me/avatar',
      {
        config: { authenticated: true, rateLimit: { max: 20, timeWindow: '1 hour' } },
        schema: s.setMineSchema,
      },
      c.setMine,
    );
    app.delete(
      '/me/avatar',
      {
        config: { authenticated: true, rateLimit: { max: 20, timeWindow: '1 hour' } },
        schema: s.removeMineSchema,
      },
      c.removeMine,
    );
    app.get(
      '/users/:userId/avatar',
      { config: { authenticated: true }, schema: s.readSchema },
      c.read,
    );
  };
}
