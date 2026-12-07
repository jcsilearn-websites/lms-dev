import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../db/client';
import { auditInsertFrom } from '../audit';
import { type CourseAccessRow, type CourseAccessSpec, courseAccessCte } from '../courses';
import { questionSkillTagsFrom } from '../skills';

// SQL of the bulk import. A person's calls carry the course access check in their statement; the worker's calls run under the
// job's own tenant. Every change of state writes its audit row in the same statement.

type Row = Record<string, unknown>;
const asAcc = (v: unknown): CourseAccessRow | null => (v as CourseAccessRow | null) ?? null;
const allowed = sql`EXISTS (SELECT 1 FROM acc WHERE acc.visible AND acc.allowed)`;

const json = (alias: SQL): SQL => sql`jsonb_build_object(
  'id', ${alias}.id, 'courseId', ${alias}.course_id, 'fileName', ${alias}.file_name, 'format', ${alias}.format,
  'status', ${alias}.status, 'totalRows', ${alias}.total_rows, 'processedRows', ${alias}.processed_rows,
  'invalidRows', ${alias}.invalid_rows, 'createdCount', ${alias}.created_count, 'failure', ${alias}.failure,
  'fileSha256', ${alias}.file_sha256,
  'createdAt', to_char(${alias}.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'duplicateOf', (SELECT d.id FROM lms.question_bulk_imports d
                   WHERE d.tenant_id = ${alias}.tenant_id AND d.course_id = ${alias}.course_id AND d.status = 'applied'
                     AND d.content_hash = ${alias}.content_hash AND d.id <> ${alias}.id))`;

/** one audit row per row of `from`, which has id and course_id: folded into the statement that makes the change */
const audit = (tenantId: string, actorUserId: string, action: string, from: SQL): SQL =>
  sql`${auditInsertFrom(
    { id: sql`lms.uuid_v7()`, tenantId, actorUserId, action, targetType: 'question_import' },
    {
      from: sql`${from} x`,
      targetId: sql`x.id`,
      metadata: sql`jsonb_build_object('courseId', x.course_id)`,
    },
  )} RETURNING 1`;

export function createQuestionBulkRepository() {
  return {
    async access(tx: Executor, a: CourseAccessSpec): Promise<CourseAccessRow | null> {
      const res = await tx.execute(
        sql`WITH ${courseAccessCte(a)} SELECT to_jsonb(acc) AS acc FROM acc`,
      );
      return asAcc((res.rows[0] as Row | undefined)?.acc);
    },

    /** The import of a request key (of any course of the college: a key names one intention). */
    async byKey(
      tx: Executor,
      a: CourseAccessSpec,
      requestKey: string,
    ): Promise<{ acc: CourseAccessRow | null; row: Row | null }> {
      const res = await tx.execute(sql`
        WITH ${courseAccessCte(a)}
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc,
               (SELECT ${json(sql`i`)} FROM lms.question_bulk_imports i
                 WHERE i.tenant_id = ${a.tenantId}::uuid AND i.request_key = ${requestKey}::uuid AND ${allowed}) AS row`);
      const r = res.rows[0] as Row;
      return { acc: asAcc(r.acc), row: (r.row as Row | null) ?? null };
    },

    async insert(
      tx: Executor,
      a: CourseAccessSpec,
      n: {
        id: string;
        requestKey: string;
        fileName: string;
        format: string;
        sha256: string;
        storageKey: string;
        mayTagSkills: boolean;
      },
    ): Promise<Row | null> {
      const res = await tx.execute(sql`
        WITH ${courseAccessCte(a)},
        ins AS (
          INSERT INTO lms.question_bulk_imports
            (id, tenant_id, course_id, created_by, request_key, file_name, format, file_sha256, storage_key, may_tag_skills)
          SELECT ${n.id}::uuid, ${a.tenantId}::uuid, ${a.courseId}::uuid, ${a.userId}::uuid, ${n.requestKey}::uuid,
                 ${n.fileName}, ${n.format}, ${n.sha256}, ${n.storageKey}, ${n.mayTagSkills}
            FROM acc WHERE acc.visible AND acc.allowed
          RETURNING *),
        au AS (${audit(a.tenantId, a.userId, 'question.bulk_uploaded', sql`ins`)})
        SELECT ${json(sql`ins`)} AS row, (SELECT count(*) FROM au) AS n FROM ins`);
      return ((res.rows[0] as Row | undefined)?.row as Row | undefined) ?? null;
    },

    async get(
      tx: Executor,
      a: CourseAccessSpec,
      id: string,
    ): Promise<{ acc: CourseAccessRow | null; row: Row | null }> {
      const res = await tx.execute(sql`
        WITH ${courseAccessCte(a)}
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc,
               (SELECT ${json(sql`i`)} FROM lms.question_bulk_imports i
                 WHERE i.tenant_id = ${a.tenantId}::uuid AND i.course_id = ${a.courseId}::uuid AND i.id = ${id}::uuid
                   AND ${allowed}) AS row`);
      const r = res.rows[0] as Row;
      return { acc: asAcc(r.acc), row: (r.row as Row | null) ?? null };
    },

    async errors(
      tx: Executor,
      a: CourseAccessSpec,
      id: string,
      after: number,
      limit: number,
    ): Promise<{ acc: CourseAccessRow | null; found: boolean; rows: Row[] }> {
      const res = await tx.execute(sql`
        WITH ${courseAccessCte(a)},
        imp AS (SELECT i.id FROM lms.question_bulk_imports i
                 WHERE i.tenant_id = ${a.tenantId}::uuid AND i.course_id = ${a.courseId}::uuid AND i.id = ${id}::uuid
                   AND ${allowed})
        SELECT (SELECT to_jsonb(acc) FROM acc) AS acc, EXISTS (SELECT 1 FROM imp) AS found,
               coalesce((SELECT jsonb_agg(jsonb_build_object('rowNo', p.row_no, 'errors', p.errors) ORDER BY p.row_no)
                           FROM (SELECT r.row_no, r.errors FROM lms.question_bulk_rows r, imp
                                  WHERE r.tenant_id = ${a.tenantId}::uuid AND r.import_id = imp.id AND r.parsed IS NULL
                                    AND r.row_no > ${after}
                                  ORDER BY r.row_no LIMIT ${limit}) p), '[]'::jsonb) AS rows`);
      const r = res.rows[0] as Row;
      return { acc: asAcc(r.acc), found: r.found === true, rows: r.rows as Row[] };
    },

    /** The row's lock, for the person's decision (confirm or cancel). */
    async lock(tx: Executor, a: CourseAccessSpec, id: string): Promise<Row | null> {
      const res = await tx.execute(sql`
        SELECT status, invalid_rows FROM lms.question_bulk_imports
         WHERE tenant_id = ${a.tenantId}::uuid AND course_id = ${a.courseId}::uuid AND id = ${id}::uuid
         FOR NO KEY UPDATE`);
      return (res.rows[0] as Row | undefined) ?? null;
    },

    async decide(
      tx: Executor,
      a: CourseAccessSpec,
      id: string,
      status: 'committing' | 'cancelled',
    ): Promise<void> {
      const action = status === 'cancelled' ? 'question.bulk_cancelled' : 'question.bulk_confirmed';
      await tx.execute(sql`
        WITH upd AS (
          UPDATE lms.question_bulk_imports
             SET status = ${status}, finished_at = CASE WHEN ${status}::text = 'cancelled' THEN now() END
           WHERE tenant_id = ${a.tenantId}::uuid AND id = ${id}::uuid
          RETURNING id, course_id),
        au AS (${audit(a.tenantId, a.userId, action, sql`upd`)})
        SELECT count(*) FROM au`);
    },

    // ---------------------------------------------------------------- the worker
    async work(tx: Executor, tenantId: string, id: string): Promise<Row | null> {
      const res = await tx.execute(sql`
        SELECT id, course_id, created_by, format, storage_key, may_tag_skills, status, processed_rows
          FROM lms.question_bulk_imports WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid`);
      return (res.rows[0] as Row | undefined) ?? null;
    },

    async skills(tx: Executor, tenantId: string): Promise<{ key: string; id: string }[]> {
      const res = await tx.execute(sql`
        SELECT lower(key) AS key, id FROM lms.skills
         WHERE tenant_id = ${tenantId}::uuid AND archived_at IS NULL ORDER BY key LIMIT 1000`);
      return res.rows as { key: string; id: string }[];
    },

    /** One batch of staged rows and the progress, in one statement. A repeated batch changes nothing. */
    async stage(
      tx: Executor,
      tenantId: string,
      id: string,
      rows: unknown[],
      upTo: number,
    ): Promise<void> {
      await tx.execute(sql`
        WITH ins AS (
          INSERT INTO lms.question_bulk_rows (tenant_id, import_id, row_no, question_id, version_id, parsed, errors)
          SELECT ${tenantId}::uuid, i.id, x."rowNo", x."questionId", x."versionId", x.parsed, x.errors
            FROM lms.question_bulk_imports i
           CROSS JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
              AS x("rowNo" integer, "questionId" uuid, "versionId" uuid, parsed jsonb, errors jsonb)
           WHERE i.tenant_id = ${tenantId}::uuid AND i.id = ${id}::uuid AND i.status = 'validating'
          ON CONFLICT (tenant_id, import_id, row_no) DO NOTHING)
        UPDATE lms.question_bulk_imports SET processed_rows = greatest(processed_rows, ${upTo})
         WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND status = 'validating'`);
    },

    async validated(
      tx: Executor,
      tenantId: string,
      id: string,
      v: { total: number; invalid: number; hash: string },
    ): Promise<void> {
      await tx.execute(sql`
        UPDATE lms.question_bulk_imports
           SET status = 'validated', total_rows = ${v.total}, processed_rows = ${v.total}, invalid_rows = ${v.invalid},
               content_hash = ${v.hash}
         WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND status = 'validating'`);
    },

    async failed(
      tx: Executor,
      tenantId: string,
      id: string,
      uploader: string,
      failure: string,
    ): Promise<void> {
      await tx.execute(sql`
        WITH upd AS (
          UPDATE lms.question_bulk_imports SET status = 'failed', failure = ${failure.slice(0, 300)}, finished_at = now()
           WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND status IN ('validating', 'committing')
          RETURNING id, course_id),
        au AS (${audit(tenantId, uploader, 'question.bulk_failed', sql`upd`)})
        SELECT count(*) FROM au`);
    },

    /**
     * EVERY question of a confirmed import in one statement: versions, tags and skill tags with them, the import marked and
     * audited. The row is locked first (the caller's transaction), so a second worker waits and then finds nothing to do.
     * Returns the number created, or null when there is nothing to commit.
     */
    async commit(tx: Executor, tenantId: string, id: string): Promise<number | null> {
      const lock = await tx.execute(sql`
        SELECT course_id, created_by FROM lms.question_bulk_imports
         WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid AND status = 'committing' FOR NO KEY UPDATE`);
      const imp = lock.rows[0] as { course_id: string; created_by: string } | undefined;
      if (!imp) return null;
      const res = await tx.execute(sql`
        WITH src AS MATERIALIZED (
          SELECT question_id, version_id, parsed FROM lms.question_bulk_rows
           WHERE tenant_id = ${tenantId}::uuid AND import_id = ${id}::uuid AND parsed IS NOT NULL),
        qn AS (
          INSERT INTO lms.questions (id, tenant_id, course_id, current_version_id, created_by)
          SELECT question_id, ${tenantId}::uuid, ${imp.course_id}::uuid, version_id, ${imp.created_by}::uuid FROM src
          RETURNING 1),
        ver AS (
          INSERT INTO lms.question_versions
            (id, tenant_id, question_id, version, type, difficulty, presentation, answer_key, created_by)
          SELECT version_id, ${tenantId}::uuid, question_id, 1, parsed ->> 'type', parsed ->> 'difficulty',
                 parsed -> 'presentation', parsed -> 'answerKey', ${imp.created_by}::uuid FROM src),
        tg AS (
          INSERT INTO lms.question_tags (tenant_id, course_id, question_id, tag)
          SELECT ${tenantId}::uuid, ${imp.course_id}::uuid, s.question_id, t.tag
            FROM src s CROSS JOIN LATERAL jsonb_array_elements_text(s.parsed -> 'tags') t(tag)),
        sk AS (${questionSkillTagsFrom(
          tenantId,
          sql`(SELECT s.question_id, (k.v ->> 'skillId')::uuid AS skill_id, (k.v ->> 'weight')::smallint AS weight
                 FROM src s CROSS JOIN LATERAL jsonb_array_elements(s.parsed -> 'skills') k(v)) x`,
        )}),
        upd AS (
          UPDATE lms.question_bulk_imports
             SET status = 'applied', created_count = (SELECT count(*) FROM src), finished_at = now()
           WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid
          RETURNING id, course_id),
        au AS (${audit(tenantId, imp.created_by, 'question.bulk_applied', sql`upd`)})
        SELECT count(*)::int AS n FROM qn`);
      return Number((res.rows[0] as { n: number }).n);
    },

    async purge(conn: Executor, now: Date): Promise<string[]> {
      const res = await conn.execute(
        sql`SELECT r_key AS key FROM lms.question_bulk_purge(${now.toISOString()}::timestamptz)`,
      );
      return (res.rows as { key: string }[]).map((r) => r.key);
    },
  };
}
export type QuestionBulkRepository = ReturnType<typeof createQuestionBulkRepository>;
