import { sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';

export interface AvatarMeta {
  version: number;
}
export interface AvatarBytes {
  version: number;
  etag: string;
  bytes: Buffer;
}

export function createAvatarsRepository() {
  return {
    /** The caller's photo version, or null. RLS lets a person read their own row. */
    async versionOf(tx: Executor, userId: string): Promise<AvatarMeta | null> {
      const r = await tx.execute(
        sql`SELECT version FROM lms.user_avatars WHERE user_id = ${userId}`,
      );
      const row = r.rows[0] as { version: number } | undefined;
      return row ? { version: row.version } : null;
    },

    /** Replaces the photo (a new version number: the URL changes, so every cache lets go of the old one). */
    async upsert(
      tx: Executor,
      userId: string,
      bytes: Buffer,
      width: number,
      etag: string,
    ): Promise<number> {
      const r = await tx.execute(sql`
        INSERT INTO lms.user_avatars (user_id, bytes, width, etag)
        VALUES (${userId}, ${bytes}, ${width}, ${etag})
        ON CONFLICT (user_id) DO UPDATE
          SET bytes = excluded.bytes, width = excluded.width, etag = excluded.etag,
              version = lms.user_avatars.version + 1, updated_at = now()
        RETURNING version`);
      return (r.rows[0] as { version: number }).version;
    },

    async remove(tx: Executor, userId: string): Promise<boolean> {
      const r = await tx.execute(
        sql`DELETE FROM lms.user_avatars WHERE user_id = ${userId} RETURNING 1 AS x`,
      );
      return r.rows.length > 0;
    },

    /** Somebody's photo as the row-level policy lets the caller see it (their own, or a member of the same college). */
    async read(tx: Executor, userId: string): Promise<AvatarBytes | null> {
      const r = await tx.execute(
        sql`SELECT version, etag, bytes FROM lms.user_avatars WHERE user_id = ${userId}`,
      );
      const row = r.rows[0] as { version: number; etag: string; bytes: Buffer } | undefined;
      return row ?? null;
    },
  };
}
export type AvatarsRepository = ReturnType<typeof createAvatarsRepository>;
