import type { FastifyReply, FastifyRequest } from 'fastify';
import { contextFrom } from '../../core/context';
import type { AvatarsService } from './avatars.service';

export function createAvatarsController(deps: { avatarsService: AvatarsService }) {
  const { avatarsService: s } = deps;
  return {
    mine: (request: FastifyRequest) => s.mine(contextFrom(request)),
    setMine: (request: FastifyRequest<{ Body: { image: string } }>) =>
      s.setMine(contextFrom(request), request.body.image),
    removeMine: (request: FastifyRequest) => s.removeMine(contextFrom(request)),

    /** The image itself: a fixed content type, no sniffing, private caching (the URL carries the version), an ETag. */
    read: async (request: FastifyRequest<{ Params: { userId: string } }>, reply: FastifyReply) => {
      const row = await s.read(contextFrom(request), request.params.userId);
      void reply
        .header('content-type', 'image/webp')
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'; sandbox")
        .header('cache-control', 'private, max-age=31536000, immutable')
        .header('etag', `"${row.etag}"`);
      if (request.headers['if-none-match'] === `"${row.etag}"`) return reply.code(304).send();
      return reply.send(row.bytes);
    },
  };
}
export type AvatarsController = ReturnType<typeof createAvatarsController>;
