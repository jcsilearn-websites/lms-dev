import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../../../db/client';

export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const ME = (t: string, userId: string) =>
  sql`SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'`;

export function createProjectRepository() {
  return {
    /** ONE statement: the member and the college switch are checked IN the insert; no row back = refused (the caller asks why) */
    async insert(
      tx: Executor,
      t: string,
      userId: string,
      c: {
        id: string;
        sha256: string;
        parserVersion: number;
        format: string;
        report: unknown;
        score: number | null;
        now: Date;
      },
    ): Promise<Row | null> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        INSERT INTO lms.ailab_project_checks (tenant_id, id, membership_id, file_sha256, parser_version, format_detected, report, score, created_at)
        SELECT ${U(t)}, ${U(c.id)}, me.id, ${c.sha256}, ${c.parserVersion}, ${c.format}, ${JSON.stringify(c.report)}::jsonb, ${c.score}, ${c.now.toISOString()}::timestamptz
          FROM me WHERE coalesce((lms.ailab_settings(${U(t)}) ->> 'enabled')::boolean, false)
        RETURNING id, format_detected AS format, score, file_sha256 AS "fileSha256", report, created_at AS "createdAt"`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async member(
      tx: Executor,
      t: string,
      userId: string,
    ): Promise<{ membershipId: string | null; settings: Row }> {
      const r = await tx.execute(
        sql`SELECT (${ME(t, userId)}) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings`,
      );
      return r.rows[0] as never;
    },
    async list(
      tx: Executor,
      t: string,
      userId: string,
      limit: number,
    ): Promise<{ membershipId: string | null; settings: Row; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               coalesce((SELECT json_agg(x ORDER BY x."createdAt" DESC, x.id DESC) FROM (
                   SELECT p.id, p.format_detected AS format, p.score, p.file_sha256 AS "fileSha256", p.report, p.created_at AS "createdAt"
                     FROM lms.ailab_project_checks p WHERE p.tenant_id = ${U(t)} AND p.membership_id = (SELECT id FROM me)
                    ORDER BY p.created_at DESC, p.id DESC LIMIT ${limit}) x), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },
  };
}
export type ProjectRepository = ReturnType<typeof createProjectRepository>;
