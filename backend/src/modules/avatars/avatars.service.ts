import { createHash } from 'node:crypto';
import type { RequestContext } from '../../core/context';
import type { Database } from '../../db/client';
import type { AuditEntryInput } from '../audit';
import { AvatarInvalidError, AvatarNotFoundError } from './avatars.errors';
import { checkAvatar } from './avatars.image';
import type { AvatarBytes, AvatarsRepository } from './avatars.repository';
import type { MyAvatar } from './avatars.schemas';

type RecordIn = (
  tx: import('../../db/client').Executor,
  tenantId: string,
  e: AuditEntryInput,
) => Promise<void>;

export function createAvatarsService(deps: {
  db: Pick<Database, 'withTenant' | 'withUser'>;
  avatarsRepo: AvatarsRepository;
  recordIn: RecordIn;
}) {
  const { db, avatarsRepo: repo, recordIn } = deps;
  const urlOf = (userId: string, version: number | null): MyAvatar =>
    version === null
      ? { url: null, version: null }
      : { url: `/api/users/${userId}/avatar?v=${version}`, version };

  // a signed-in person's own row: on a college host the transaction carries the tenant too (so the audit row can be written in it),
  // on the admin host only the user
  const own = <T>(
    ctx: RequestContext,
    fn: (tx: import('../../db/client').Executor) => Promise<T>,
  ) =>
    ctx.tenantId
      ? db.withTenant(ctx.tenantId, fn, { userId: ctx.userId })
      : db.withUser(ctx.userId, fn);

  return {
    async mine(ctx: RequestContext): Promise<MyAvatar> {
      const meta = await own(ctx, (tx) => repo.versionOf(tx, ctx.userId));
      return urlOf(ctx.userId, meta?.version ?? null);
    },

    async setMine(ctx: RequestContext, imageBase64: string): Promise<MyAvatar> {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) throw new AvatarInvalidError();
      const bytes = Buffer.from(imageBase64, 'base64');
      const verdict = checkAvatar(bytes);
      if (!verdict.ok) throw new AvatarInvalidError();
      const etag = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
      const version = await own(ctx, async (tx) => {
        const v = await repo.upsert(tx, ctx.userId, bytes, verdict.width, etag);
        if (ctx.tenantId) {
          await recordIn(tx, ctx.tenantId, {
            actorUserId: ctx.userId,
            action: 'profile.photo_changed',
            targetType: 'user',
            targetId: ctx.userId,
            metadata: { bytes: bytes.length },
          });
        }
        return v;
      });
      return urlOf(ctx.userId, version);
    },

    async removeMine(ctx: RequestContext): Promise<MyAvatar> {
      await own(ctx, async (tx) => {
        const removed = await repo.remove(tx, ctx.userId);
        if (removed && ctx.tenantId) {
          await recordIn(tx, ctx.tenantId, {
            actorUserId: ctx.userId,
            action: 'profile.photo_removed',
            targetType: 'user',
            targetId: ctx.userId,
          });
        }
      });
      return urlOf(ctx.userId, null);
    },

    /** The photo of `userId` as the policy lets the caller see it; a photo nobody may see is simply "not found". */
    async read(ctx: RequestContext, userId: string): Promise<AvatarBytes> {
      const row = await own(ctx, (tx) => repo.read(tx, userId));
      if (!row) throw new AvatarNotFoundError();
      return row;
    },
  };
}
export type AvatarsService = ReturnType<typeof createAvatarsService>;
