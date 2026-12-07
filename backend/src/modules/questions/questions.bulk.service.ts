import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { CsvError, parse } from 'csv-parse/sync';
import type { BulkErrorsDto, BulkImportDto } from '../../contracts';
import { can, participationsGranting } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { csvLine } from '../../core/csv';
import { ForbiddenError } from '../../core/errors';
import type { JobContext } from '../../core/handlers';
import { type OpLog, silentLog, startOp } from '../../core/oplog';
import { readAll, retryStorage, type StorageProvider, storageKey } from '../../core/storage';
import { counter, histogram } from '../../core/telemetry';
import { newId } from '../../core/uuid';
import { xlsxStream } from '../../core/xlsx';
import { readXlsx, XlsxReadError } from '../../core/xlsx-read';
import type { Database, Executor } from '../../db/client';
import { pgConstraint } from '../../db/pg-errors';
import { assertCourseAccess, type CourseAccessSpec } from '../courses';
import type { JobsService } from '../jobs';
import {
  bulkTemplateCsv,
  bulkTemplateRows,
  contentHash,
  MAX_BULK_BYTES,
  MAX_BULK_ROWS,
  mapBulkHeader,
  parseBulkRow,
} from './questions.bulk';
import type { QuestionBulkRepository } from './questions.bulk.repository';
import {
  BulkImportConflictError,
  BulkImportNotFoundError,
  QuestionImportFileError,
} from './questions.errors';

// Bulk import: the request only stores the file; reading, validating and creating happen in the worker. Two phases, the second
// atomic. A crash is harmless: validation continues after the last staged batch, a commit is one transaction.
// Lock order: only the import's own row (FOR NO KEY UPDATE), by the person's decision and by the worker's commit.

export const BULK_QUEUE = 'questions.bulk';
const BATCH = 500;
const MAX_UNPACKED = 40 * 1024 * 1024;

type Row = Record<string, unknown>;
const dto = (r: Row): BulkImportDto => {
  const { fileSha256: _, ...rest } = r;
  return rest as unknown as BulkImportDto;
};

/** why a file can not be used at all, in words for the person who uploaded it */
class UnreadableFile extends Error {}

const running = () =>
  new BulkImportConflictError(
    'import_in_progress',
    'Another import of this course is being worked on: wait until it has finished',
  );

/** the cells of the file, header row first */
export function bulkCells(
  format: string,
  bytes: Buffer,
  formulas?: Map<number, Set<number>>,
): string[][] {
  try {
    if (format === 'xlsx')
      return readXlsx(
        bytes,
        { maxRows: MAX_BULK_ROWS + 1, maxColumns: 40, maxPartBytes: MAX_UNPACKED },
        formulas,
      );
    return parse(bytes, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      to: MAX_BULK_ROWS + 2,
      max_record_size: 100_000,
    }) as string[][];
  } catch (err) {
    if (err instanceof XlsxReadError) throw new UnreadableFile(err.message);
    if (err instanceof CsvError) throw new UnreadableFile('The file is not valid CSV');
    throw err;
  }
}

export function createQuestionBulkService(deps: {
  db: Database;
  bulkRepo: QuestionBulkRepository;
  storage: StorageProvider;
  jobs: Pick<JobsService, 'enqueue'>;
  log?: OpLog;
  now?: () => Date;
}) {
  const { db, bulkRepo: repo, storage, jobs } = deps;
  const log = deps.log ?? silentLog;
  const now = deps.now ?? (() => new Date());

  const spec = (ctx: RequestContext, courseId: string): CourseAccessSpec => {
    if (!ctx.tenantId) throw new ForbiddenError();
    return {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      courseId,
      viewAll: can(ctx, 'course.read'),
      accountAllowed: can(ctx, 'question.manage'),
      allowedBy: participationsGranting('question.manage'),
    };
  };
  const mustManage = async (a: CourseAccessSpec): Promise<void> => {
    assertCourseAccess(await db.withTenant(a.tenantId, (tx) => repo.access(tx, a)));
  };
  const count = (result: string) =>
    counter('lms_question_bulk_imports_total', 'Bulk question imports by outcome').add(1, {
      result,
    });

  async function readIn(
    tx: Executor,
    a: CourseAccessSpec,
    importId: string,
  ): Promise<BulkImportDto> {
    const r = await repo.get(tx, a, importId);
    assertCourseAccess(r.acc);
    if (!r.row) throw new BulkImportNotFoundError();
    return dto(r.row);
  }

  const enqueue = (tx: Parameters<JobsService['enqueue']>[0], tenantId: string, importId: string) =>
    jobs.enqueue(tx, { queue: BULK_QUEUE, tenantId, payload: { importId } });

  async function errorRows(a: CourseAccessSpec, importId: string, after: number, limit: number) {
    const r = await db.withTenant(a.tenantId, (tx) => repo.errors(tx, a, importId, after, limit));
    assertCourseAccess(r.acc);
    if (!r.found) throw new BulkImportNotFoundError();
    return r.rows as unknown as BulkErrorsDto['items'];
  }

  async function validate(
    tenantId: string,
    imp: Row,
    signal: AbortSignal,
  ): Promise<{ rows: number; invalid: number }> {
    const id = imp.id as string;
    const key = imp.storage_key as string;
    const bytes = await retryStorage(() => readAll(storage, key, MAX_BULK_BYTES));
    if (!bytes) throw new UnreadableFile('The uploaded file is gone: upload it again');
    const formulas = new Map<number, Set<number>>();
    const [header, ...records] = bulkCells(imp.format as string, bytes, formulas);
    if (!header) throw new UnreadableFile('The file is empty');
    const h = mapBulkHeader(header);
    if (!h.ok) throw new UnreadableFile(h.message);
    if (records.length === 0) throw new UnreadableFile('The file has a header but no questions');
    if (records.length > MAX_BULK_ROWS)
      throw new UnreadableFile(`The file has more than ${MAX_BULK_ROWS} rows: split it`);
    const skills = new Map(
      (await db.withTenant(tenantId, (tx) => repo.skills(tx, tenantId))).map((s) => [s.key, s.id]),
    );
    const context = { skills, mayTagSkills: imp.may_tag_skills === true };
    const canonical: string[][] = [];
    let invalid = 0;
    let batch: unknown[] = [];
    const done = Number(imp.processed_rows);
    for (const [i, record] of records.entries()) {
      // row 0 of the file is the header
      const row = parseBulkRow(h.index, record, context, formulas.get(i + 1));
      canonical.push(row.canonical);
      if (!row.parsed) invalid++;
      const rowNo = i + 1;
      if (rowNo > done)
        batch.push({
          rowNo,
          questionId: newId(),
          versionId: newId(),
          parsed: row.parsed,
          errors: row.errors,
        });
      if (batch.length > 0 && (batch.length === BATCH || rowNo === records.length)) {
        if (signal.aborted) throw new Error('stopped: the job continues later');
        const rows = batch;
        batch = [];
        await db.withTenant(tenantId, (tx) => repo.stage(tx, tenantId, id, rows, rowNo));
        // parsing is pure CPU: let heartbeats and other jobs of this process run between batches
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    await db.withTenant(tenantId, (tx) =>
      repo.validated(tx, tenantId, id, {
        total: records.length,
        invalid,
        hash: contentHash(canonical),
      }),
    );
    count('validated');
    // the staged rows are all that is needed now; the purge removes the file if this fails
    await storage.remove([key]).catch(() => {});
    return { rows: records.length, invalid };
  }

  return {
    async templateCsv(ctx: RequestContext, courseId: string): Promise<string> {
      await mustManage(spec(ctx, courseId));
      return bulkTemplateCsv();
    },

    async templateXlsx(ctx: RequestContext, courseId: string): Promise<Readable> {
      await mustManage(spec(ctx, courseId));
      return xlsxStream('Questions', bulkTemplateRows());
    },

    /** Stores the file and queues the check. The same request key with the same bytes answers with the same import. */
    async upload(
      ctx: RequestContext,
      courseId: string,
      requestKey: string,
      file: { name: string; stream: Readable },
    ): Promise<BulkImportDto> {
      const a = spec(ctx, courseId);
      const name = (file.name.split(/[\\/]/).pop() ?? '').slice(0, 255);
      const format = /\.csv$/i.test(name) ? 'csv' : /\.xlsx$/i.test(name) ? 'xlsx' : null;
      if (!format) {
        file.stream.resume();
        throw new QuestionImportFileError(400, 'unsupported_file', 'Upload a .csv or .xlsx file');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      const tooLarge = () =>
        new QuestionImportFileError(413, 'file_too_large', 'The file is larger than 5 MB');
      try {
        for await (const chunk of file.stream) {
          size += (chunk as Buffer).length;
          if (size > MAX_BULK_BYTES) throw tooLarge();
          chunks.push(chunk as Buffer);
        }
        // the multipart limit does not fail a stream that is read like this: it cuts it off and says so here
        if ((file.stream as { truncated?: boolean }).truncated) throw tooLarge();
      } catch (err) {
        file.stream.destroy();
        if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw tooLarge();
        throw err;
      }
      if (size === 0) throw new QuestionImportFileError(400, 'empty_file', 'The file is empty');
      const bytes = Buffer.concat(chunks);
      const sha256 = createHash('sha256').update(bytes).digest('hex');

      const repeat = async (): Promise<BulkImportDto | null> => {
        const r = await db.withTenant(a.tenantId, (tx) => repo.byKey(tx, a, requestKey));
        assertCourseAccess(r.acc);
        if (!r.row) return null;
        if (r.row.fileSha256 !== sha256 || r.row.courseId !== courseId)
          throw new BulkImportConflictError(
            'request_key_reused',
            'This request key was already used for another import',
          );
        return dto(r.row);
      };
      const earlier = await repeat();
      if (earlier) return earlier;

      const id = newId();
      const key = storageKey(a.tenantId, id);
      await storage.put(key, Readable.from([bytes]), MAX_BULK_BYTES);
      try {
        const row = await db.withTenant(a.tenantId, async (tx) => {
          const made = await repo.insert(tx, a, {
            id,
            requestKey,
            fileName: name,
            format,
            sha256,
            storageKey: key,
            mayTagSkills: can(ctx, 'skill.manage'),
          });
          if (made) await enqueue(tx, a.tenantId, id);
          return made;
        });
        if (!row) throw new BulkImportNotFoundError();
        return dto(row);
      } catch (err) {
        await storage.remove([key]).catch(() => {});
        const constraint = pgConstraint(err);
        // a twin of this very request may have won on either unique index
        if (constraint?.startsWith('question_bulk_imports_')) {
          const twin = await repeat();
          if (twin) return twin;
        }
        if (constraint === 'question_bulk_imports_running') throw running();
        throw err;
      }
    },

    get(ctx: RequestContext, courseId: string, importId: string): Promise<BulkImportDto> {
      const a = spec(ctx, courseId);
      return db.withTenant(a.tenantId, (tx) => readIn(tx, a, importId));
    },

    async errors(
      ctx: RequestContext,
      courseId: string,
      importId: string,
      q: { after?: number | undefined; limit?: number | undefined },
    ): Promise<BulkErrorsDto> {
      const limit = q.limit ?? 100;
      const rows = await errorRows(spec(ctx, courseId), importId, q.after ?? 0, limit + 1);
      const items = rows.slice(0, limit);
      return { items, nextAfter: rows.length > limit ? (items.at(-1)?.rowNo ?? null) : null };
    },

    /** The error report as a file: every cell goes through the formula-safe CSV writer. */
    async errorsCsv(ctx: RequestContext, courseId: string, importId: string): Promise<string> {
      const rows = await errorRows(spec(ctx, courseId), importId, 0, MAX_BULK_ROWS);
      let out = csvLine(['row', 'column', 'problem']);
      for (const row of rows)
        for (const e of row.errors) out += csvLine([row.rowNo, e.column, e.message]);
      return out;
    },

    /** One transaction: what the person saw, the row's lock, the decision, the job. */
    async confirm(ctx: RequestContext, courseId: string, importId: string): Promise<BulkImportDto> {
      const a = spec(ctx, courseId);
      try {
        return await db.withTenant(a.tenantId, async (tx) => {
          const current = await readIn(tx, a, importId);
          if (current.status === 'committing' || current.status === 'applied') return current;
          if (current.duplicateOf)
            throw new BulkImportConflictError(
              'already_imported',
              'These questions were already imported into this course',
            );
          const row = await repo.lock(tx, a, importId);
          if (!row) throw new BulkImportNotFoundError();
          // a confirm that overlapped this one has done the work
          if (row.status === 'committing' || row.status === 'applied')
            return readIn(tx, a, importId);
          if (row.status !== 'validated')
            throw new BulkImportConflictError(
              'import_not_ready',
              `This import is ${String(row.status)}: only a checked one can be confirmed`,
            );
          if (Number(row.invalid_rows) > 0)
            throw new BulkImportConflictError(
              'import_has_invalid_rows',
              'Some rows have errors: correct the file and upload it again',
            );
          await repo.decide(tx, a, importId, 'committing');
          await enqueue(tx, a.tenantId, importId);
          return { ...current, status: 'committing' as const };
        });
      } catch (err) {
        if (pgConstraint(err) === 'question_bulk_imports_running') throw running();
        throw err;
      }
    },

    async cancel(ctx: RequestContext, courseId: string, importId: string): Promise<BulkImportDto> {
      const a = spec(ctx, courseId);
      return db.withTenant(a.tenantId, async (tx) => {
        const current = await readIn(tx, a, importId);
        const row = await repo.lock(tx, a, importId);
        if (!row) throw new BulkImportNotFoundError();
        if (row.status !== 'validating' && row.status !== 'validated')
          throw new BulkImportConflictError(
            'import_not_ready',
            `This import is ${String(row.status)} and can not be cancelled`,
          );
        await repo.decide(tx, a, importId, 'cancelled');
        return { ...current, status: 'cancelled' as const };
      });
    },

    /** The worker: whatever the import's state asks for. Safe to run again at any point. */
    async process(
      tenantId: string,
      importId: string,
      job: Pick<JobContext, 'attempt' | 'maxAttempts' | 'signal'>,
    ): Promise<{ status: string }> {
      const imp = await db.withTenant(tenantId, (tx) => repo.work(tx, tenantId, importId));
      const status = imp?.status as string | undefined;
      if (!imp || (status !== 'validating' && status !== 'committing'))
        return { status: status ?? 'gone' };
      const started = now().getTime();
      const op = startOp(log, 'questions.bulk', {
        tenantId,
        importId,
        step: status,
        attempt: job.attempt,
      });
      let counts: Record<string, number> = {};
      const fail = async (reason: string) => {
        count('failed');
        await db.withTenant(tenantId, (tx) =>
          repo.failed(tx, tenantId, importId, imp.created_by as string, reason),
        );
        return { status: 'failed' };
      };
      try {
        if (status === 'validating') counts = await validate(tenantId, imp, job.signal);
        else {
          const created = await db.withTenant(tenantId, (tx) =>
            repo.commit(tx, tenantId, importId),
          );
          if (created !== null) count('applied');
          counts = { created: created === null ? 0 : Number(created) };
        }
      } catch (err) {
        op.fail(err);
        if (err instanceof UnreadableFile) return fail(err.message);
        if (pgConstraint(err) === 'question_bulk_imports_applied_content')
          return fail('These questions were already imported into this course');
        if (job.attempt >= job.maxAttempts)
          await fail('The import could not be completed: nothing was created. Try again');
        throw err;
      }
      histogram('lms_question_bulk_seconds', 'Time of one bulk import phase').record(
        (now().getTime() - started) / 1000,
        { phase: status },
      );
      op.finish(counts);
      return { status: status === 'validating' ? 'validated' : 'applied' };
    },

    /** scheduled: cancels what nobody confirmed, drops old staged rows, deletes uploads that are no longer needed */
    async purge(): Promise<number> {
      const keys = await db.withoutTenant((conn) => repo.purge(conn, now()));
      if (keys.length > 0) await retryStorage(() => storage.remove(keys));
      return keys.length;
    },
  };
}
export type QuestionBulkService = ReturnType<typeof createQuestionBulkService>;
