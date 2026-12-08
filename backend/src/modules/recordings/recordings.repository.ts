import { sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';
import { type AccessRow, type AccessSpec, accessCte } from '../courses';

// SQL only. Every write is one definer function call (migration 0086).

type Row = Record<string, unknown>;
const first = (res: { rows: unknown[] }): Row => ((res.rows[0] as { r?: Row })?.r ?? {}) as Row;

export interface Own {
  tenantId: string;
  userId: string;
  offeringId: string;
}

export function createRecordingsRepository() {
  return {
    async begin(
      conn: Executor,
      p: Own & {
        attemptId: string;
        position: number;
        requestKey: string;
        id: string;
        contentType: string;
        size: number;
        grace: number;
        now: Date;
      },
    ): Promise<Row> {
      return first(
        await conn.execute(sql`SELECT lms.recording_begin(${p.tenantId}::uuid, ${p.userId}::uuid,
          ${p.offeringId}::uuid, ${p.attemptId}::uuid, ${p.position}::integer, ${p.requestKey}::uuid, ${p.id}::uuid,
          ${p.contentType}::text, ${p.size}::integer, ${p.grace}::integer, ${p.now.toISOString()}::timestamptz) AS r`),
      );
    },
    async expected(
      conn: Executor,
      p: Own & { attemptId: string; recordingId: string },
    ): Promise<Row> {
      return first(
        await conn.execute(sql`SELECT lms.recording_expected(${p.tenantId}::uuid, ${p.userId}::uuid,
          ${p.offeringId}::uuid, ${p.attemptId}::uuid, ${p.recordingId}::uuid) AS r`),
      );
    },
    async finish(
      conn: Executor,
      p: Own & {
        attemptId: string;
        recordingId: string;
        accepted: boolean;
        durationMs: number | null;
        sha256: string | null;
        now: Date;
      },
    ): Promise<Row> {
      return first(
        await conn.execute(sql`SELECT lms.recording_finish(${p.tenantId}::uuid, ${p.userId}::uuid,
          ${p.offeringId}::uuid, ${p.attemptId}::uuid, ${p.recordingId}::uuid, ${p.accepted}::boolean,
          ${p.durationMs}::integer, ${p.sha256}::text, ${p.now.toISOString()}::timestamptz) AS r`),
      );
    },
    async access(
      conn: Executor,
      p: Own & { recordingId: string; reviewAll: boolean },
    ): Promise<Row> {
      return first(
        await conn.execute(sql`SELECT lms.recording_access(${p.tenantId}::uuid, ${p.userId}::uuid,
          ${p.offeringId}::uuid, ${p.recordingId}::uuid, ${p.reviewAll}::boolean) AS r`),
      );
    },
    async offeringAccess(tx: Executor, a: AccessSpec): Promise<AccessRow | null> {
      const res = await tx.execute(sql`
        WITH ${accessCte(a)} SELECT to_jsonb(acc) AS acc FROM acc`);
      return ((res.rows[0] as { acc?: AccessRow } | undefined)?.acc ?? null) as AccessRow | null;
    },
    async status(tx: Executor, tenantId: string): Promise<Record<string, number>> {
      const res = await tx.execute(sql`
        SELECT count(*) FILTER (WHERE status = 'ready')::int AS kept,
               count(*) FILTER (WHERE status = 'pending')::int AS "waitingForUpload",
               count(*) FILTER (WHERE status = 'deleted' AND removed_at IS NULL)::int AS "waitingForRemoval",
               count(*) FILTER (WHERE removed_at IS NOT NULL AND deleted_reason = 'erased')::int AS erased,
               count(*) FILTER (WHERE removed_at IS NOT NULL AND deleted_reason = 'rejected')::int AS rejected,
               count(*) FILTER (WHERE removed_at IS NOT NULL AND deleted_reason = 'abandoned')::int AS abandoned
          FROM lms.speaking_recordings WHERE tenant_id = ${tenantId}::uuid`);
      return res.rows[0] as Record<string, number>;
    },
    async sweep(conn: Executor, now: Date, limit: number): Promise<{ id: string; key: string }[]> {
      const res = await conn.execute(
        sql`SELECT r_id AS id, r_key AS key FROM lms.recording_sweep(${now.toISOString()}::timestamptz, ${limit}::integer)`,
      );
      return res.rows as { id: string; key: string }[];
    },
    async removed(conn: Executor, ids: string[], now: Date): Promise<number> {
      const list = sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      );
      const res = await conn.execute(
        sql`SELECT lms.recording_removed(ARRAY[${list}]::uuid[], ${now.toISOString()}::timestamptz) AS n`,
      );
      return Number((res.rows[0] as { n: number }).n);
    },
  };
}
export type RecordingsRepository = ReturnType<typeof createRecordingsRepository>;
