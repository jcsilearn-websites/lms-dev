import { customType, integer, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lms } from '../../db/lms-schema';

// Migration 0107 (step 19, ADR 0041): one profile photo per account.
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const at = (name: string) => timestamp(name, { withTimezone: true });

export const userAvatars = lms.table('user_avatars', {
  userId: uuid('user_id').primaryKey(),
  version: integer('version').notNull().default(1),
  contentType: text('content_type').notNull().default('image/webp'),
  bytes: bytea('bytes').notNull(),
  width: smallint('width').notNull(),
  etag: text('etag').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});
