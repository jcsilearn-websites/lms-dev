import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { OfferingItemParamsSchema } from '../../contracts';
import { contextFrom } from '../../core/context';
import type { PagesService } from './pages.service';

export function createPagesController(deps: { pagesService: PagesService }) {
  const { pagesService: svc } = deps;
  return {
    itemPage: async (
      request: FastifyRequest<{ Params: Static<typeof OfferingItemParamsSchema> }>,
      reply: FastifyReply,
    ) => {
      // as on the playback route: the college's own host (a CDN provider scopes its cookie to it)
      const origin = `https://${(request.headers.host ?? '').split(':')[0]}`;
      const { playback, ...page } = await svc.itemPage(
        contextFrom(request),
        request.params.id,
        request.params.itemId,
        origin,
      );
      if (!playback) return page as never;
      const { cookie, ...session } = playback;
      if (cookie) {
        void reply.header(
          'set-cookie',
          `${cookie.name}=${cookie.value}; Path=${cookie.path}; Max-Age=${cookie.maxAgeSeconds}; Secure; HttpOnly; SameSite=Lax`,
        );
      }
      return { ...page, playback: session } as never;
    },
  };
}
export type PagesController = ReturnType<typeof createPagesController>;
