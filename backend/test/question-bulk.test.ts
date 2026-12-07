// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { csvLine } from '../src/core/csv';
import { newId } from '../src/core/uuid';
import { xlsxStream } from '../src/core/xlsx';
import { zipStream } from '../src/core/zip';
import { BULK_COLUMNS, bulkTemplateRows } from '../src/modules/questions/questions.bulk';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import { TestClient } from './client';
import { errorCode, type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 15 B: bulk question import. Two phases through the worker, all rows or none, idempotent twice over, resumable.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let st: Structure;
let e: Exam;
let c: TestClient;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ logLevel: 'info', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'bulk-a');
  B = await createAuthFixture(owner, 'bulk-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 0);
  c = e.instructor.client;
});
afterAll(async () => {
  for (const a of extra) await a.close();
  await t.close();
  await owner.end();
});

// The upload route allows 10 a minute for a session, counted in the instance's memory. This file uploads more than that, so it
// moves to a further instance (same database, same session) before the limit; the limit itself stays what it is.
const extra: TestApp[] = [];
let sent = 0;
function uploader(client: TestClient): TestClient {
  if (sent++ % 6 === 0) extra.push(makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } }));
  const next = new TestClient(extra.at(-1)!, A.host);
  next.cookies = client.cookies;
  return next;
}

const base = (course = e.courseId) => `/courses/${course}/question-bulk-imports`;

function upload(
  client: TestClient,
  content: Buffer | string,
  opts: { name?: string; key?: string; course?: string } = {},
) {
  const boundary = `----qb${newId()}`;
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${opts.name ?? 'q.csv'}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    ),
    Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return uploader(client).request(
    'POST',
    `${base(opts.course)}?requestKey=${opts.key ?? newId()}`,
    {
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    },
  );
}

// written raw on purpose: the product's csvLine would neutralise the very formulas these tests send in
const csvOf = (rows: readonly (readonly string[])[]) =>
  rows.map((r) => `${r.map((v) => `"${v.replaceAll('"', '""')}"`).join(',')}\r\n`).join('');
const row = (cells: Record<string, string>) => BULK_COLUMNS.map((col) => cells[col] ?? '');
const tf = (question: string, extra: Record<string, string> = {}) =>
  row({ type: 'true_false', question, correct: 'true', ...extra });
const fileOf = (rows: string[][]) => csvOf([[...BULK_COLUMNS], ...rows]);

async function xlsxOf(rows: readonly (readonly string[])[]): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await xlsxStream('Questions', rows)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const jobCtx = (over: { attempt?: number; signal?: { aborted: boolean } } = {}) => ({
  jobId: 'j',
  queue: 'questions.bulk',
  tenantId: A.tenantId,
  attempt: over.attempt ?? 1,
  maxAttempts: 3,
  signal: (over.signal ?? new AbortController().signal) as AbortSignal,
});
const work = (importId: string, over: Parameters<typeof jobCtx>[0] = {}) =>
  t.app.modules.handlers['questions.bulk']!.run({ importId }, jobCtx(over));

const one = async (sql: string, args: unknown[] = []) =>
  Number((await owner.query(sql, args)).rows[0].n);
const questionCount = (course = e.courseId) =>
  one('SELECT count(*) AS n FROM lms.questions WHERE course_id = $1', [course]);
const jobCount = (importId: string) =>
  one(
    "SELECT count(*) AS n FROM lms.jobs WHERE queue = 'questions.bulk' AND payload ->> 'importId' = $1",
    [importId],
  );
const get = async (id: string, client = c) => ok(await client.get(`${base()}/${id}`));

/** upload, check, confirm, apply */
async function importAll(content: Buffer | string, name = 'q.csv'): Promise<Json> {
  const imp = ok(await upload(c, content, { name }));
  await work(imp.id);
  ok(await c.post(`${base()}/${imp.id}/confirm`));
  await work(imp.id);
  return get(imp.id);
}

describe('the two phases', () => {
  it('checks the template, creates nothing until confirmed, then creates every row once', async () => {
    const tpl = await c.get(`${base()}/template.csv`);
    expect(tpl.statusCode).toBe(200);
    const before = await questionCount();

    const res = await upload(c, tpl.body);
    expect(res.statusCode, res.body).toBe(202);
    const imp = res.json() as Json;
    expect(imp).toMatchObject({ status: 'validating', totalRows: null, createdCount: 0 });
    expect(await jobCount(imp.id)).toBe(1);

    await work(imp.id);
    expect(await get(imp.id)).toMatchObject({
      status: 'validated',
      totalRows: 8,
      processedRows: 8,
      invalidRows: 0,
      duplicateOf: null,
    });
    expect(await questionCount()).toBe(before);

    const confirmed = ok(await c.post(`${base()}/${imp.id}/confirm`));
    expect(confirmed.status).toBe('committing');
    // a repeated confirm changes nothing and queues nothing more
    ok(await c.post(`${base()}/${imp.id}/confirm`));
    expect(await jobCount(imp.id)).toBe(2);
    expect(await questionCount()).toBe(before);

    await work(imp.id);
    expect(await get(imp.id)).toMatchObject({ status: 'applied', createdCount: 8 });
    // the job runs again after a crash that lost the acknowledgement
    await work(imp.id, { attempt: 2 });
    expect(await questionCount()).toBe(before + 8);

    const items = ok(await c.get(`/courses/${e.courseId}/questions`, { query: 'limit=50' }))
      .items as Json[];
    expect(items.map((q) => q.type)).toEqual(
      expect.arrayContaining([
        'fill_blank',
        'ordering',
        'matching',
        'multiple_choice',
        'numeric',
        'short_answer',
      ]),
    );
    expect(
      ok(await c.get(`/courses/${e.courseId}/questions`, { query: 'tag=astronomy' })).items,
    ).toHaveLength(1);

    const audit = await owner.query(
      'SELECT action FROM lms.audit_log WHERE target_id = $1 ORDER BY id',
      [imp.id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      'question.bulk_uploaded',
      'question.bulk_confirmed',
      'question.bulk_applied',
    ]);
    // the uploaded file is gone once it has been read
    expect(
      existsSync(path.resolve(t.app.modules.config.storage.localDir, A.tenantId, imp.id)),
    ).toBe(false);
  });

  it('the same rows are never created twice, also as XLSX', async () => {
    const tpl = await c.get(`${base()}/template.xlsx`);
    expect(tpl.statusCode).toBe(200);
    expect(tpl.headers['content-type']).toContain('spreadsheetml');
    const before = await questionCount();

    const imp = ok(await upload(c, tpl.rawPayload, { name: 'q.xlsx' }));
    await work(imp.id);
    const checked = await get(imp.id);
    expect(checked).toMatchObject({ status: 'validated', format: 'xlsx', invalidRows: 0 });
    expect(checked.duplicateOf).not.toBeNull();
    const again = await c.post(`${base()}/${imp.id}/confirm`);
    expect(again.statusCode).toBe(409);
    expect(errorCode(again)).toBe('already_imported');
    expect(await questionCount()).toBe(before);
    ok(await c.post(`${base()}/${imp.id}/cancel`));
  });

  it('reads an XLSX built from the template rows', async () => {
    const rows = bulkTemplateRows().map((r, i) => (i === 1 ? [...r] : r));
    rows[1]![1] = 'An XLSX-only question & <markup>';
    const done = await importAll(await xlsxOf(rows), 'q.xlsx');
    expect(done).toMatchObject({ status: 'applied', createdCount: 8 });
  });

  it('reports every bad row and then refuses the whole file', async () => {
    const before = await questionCount();
    const file = fileOf([
      tf('A good row'),
      row({ type: 'true_false', question: 'Wrong answer', correct: 'maybe' }),
      row({ type: 'numeric', question: 'Not a number', correct: '=1' }),
      row({ type: 'short_answer', question: 'No answer' }),
      tf('Unknown skill', { skills: '=nothing' }),
      row({ type: 'essay', question: 'Not supported', correct: 'x' }),
      row({ type: 'matching', question: 'Broken pair', option_a: 'only-left', option_b: 'a|b' }),
      tf('x'.repeat(501)),
    ]);
    const imp = ok(await upload(c, file));
    await work(imp.id);
    expect(await get(imp.id)).toMatchObject({ status: 'validated', totalRows: 8, invalidRows: 7 });

    const page = ok(await c.get(`${base()}/${imp.id}/errors`, { query: 'limit=3' }));
    expect(page.items.map((r: Json) => r.rowNo)).toEqual([2, 3, 4]);
    expect(page.items[0].errors[0].column).toBe('correct');
    const rest = ok(
      await c.get(`${base()}/${imp.id}/errors`, { query: `limit=10&after=${page.nextAfter}` }),
    );
    expect(rest.items.map((r: Json) => r.rowNo)).toEqual([5, 6, 7, 8]);
    expect(rest.nextAfter).toBeNull();

    const report = await c.get(`${base()}/${imp.id}/errors.csv`);
    expect(report.statusCode).toBe(200);
    for (const line of report.body.trim().split('\r\n'))
      for (const cell of line.split(',')) expect(cell).not.toMatch(/^"?[=+\-@]/);

    const refused = await c.post(`${base()}/${imp.id}/confirm`);
    expect(refused.statusCode).toBe(409);
    expect(errorCode(refused)).toBe('import_has_invalid_rows');
    expect(await questionCount()).toBe(before);
    expect(ok(await c.post(`${base()}/${imp.id}/cancel`)).status).toBe('cancelled');
  });

  it.each(['csv', 'xlsx'])(
    'takes text that starts with = + - @ as text (%s), stores it as written, and an export neutralises it',
    async (format) => {
      const starts = ['=1+1', '+5', '-5', '@home'].map((x) => `${x} as ${format}`);
      const cells = [[...BULK_COLUMNS], ...starts.map((question) => tf(question))];
      const content = format === 'csv' ? csvOf(cells) : await xlsxOf(cells);
      const done = await importAll(content, `q.${format}`);
      expect(done).toMatchObject({ status: 'applied', createdCount: 4, invalidRows: 0 });
      const { rows } = await owner.query(
        `SELECT presentation #>> '{stem,content,0,content,0,text}' AS stem FROM lms.question_versions
          WHERE tenant_id = $1 AND presentation #>> '{stem,content,0,content,0,text}' = ANY($2)`,
        [A.tenantId, starts],
      );
      expect(rows.map((r) => r.stem).sort()).toEqual([...starts].sort());
      // the way out: the one CSV writer of the product puts an apostrophe in front of each
      for (const stem of starts) expect(csvLine([stem]).startsWith(`'${stem[0]}`)).toBe(true);
    },
  );

  it('refuses a real spreadsheet formula, also in an accepted-looking column', async () => {
    const cell = (ref: string, text: string) =>
      `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
    const sheet = `<worksheet><sheetData><row r="1">${cell('A1', 'type')}${cell('B1', 'question')}${cell('C1', 'correct')}</row><row r="2">${cell('A2', 'true_false')}<c r="B2" t="str"><f>HYPERLINK("http://evil.example","x")</f><v>Looks innocent</v></c>${cell('C2', 'true')}</row></sheetData></worksheet>`;
    const chunks: Buffer[] = [];
    for await (const chunk of zipStream([
      {
        name: 'xl/worksheets/sheet1.xml',
        size: Buffer.byteLength(sheet),
        open: async () => Readable.from([Buffer.from(sheet)]),
      },
    ]))
      chunks.push(chunk as Buffer);
    const imp = ok(await upload(c, Buffer.concat(chunks), { name: 'q.xlsx' }));
    await work(imp.id);
    expect(await get(imp.id)).toMatchObject({ status: 'validated', invalidRows: 1 });
    const page = ok(await c.get(`${base()}/${imp.id}/errors`));
    expect(page.items[0].errors[0]).toMatchObject({
      column: 'question',
      message: expect.stringContaining('formula'),
    });
    const report = await c.get(`${base()}/${imp.id}/errors.csv`);
    for (const line of report.body.trim().split('\r\n'))
      for (const part of line.split(',')) expect(part).not.toMatch(/^"?[=+\-@]/);
    ok(await c.post(`${base()}/${imp.id}/cancel`));
  });

  it.each([
    ['not an XLSX', 'q.xlsx', 'plain text', /xlsx/],
    ['an unknown column', 'q.csv', 'type,question,correct,nonsense\r\n', /Unknown column/],
    ['no rows', 'q.csv', fileOf([]), /no questions/],
    ['too many rows', 'q.csv', fileOf(Array.from({ length: 5001 }, (_, i) => tf(`n${i}`))), /5000/],
  ])('a file that can not be used fails with the reason: %s', async (_, name, content, reason) => {
    const imp = ok(await upload(c, content, { name }));
    await work(imp.id);
    const failed = await get(imp.id);
    expect(failed.status).toBe('failed');
    expect(failed.failure).toMatch(reason);
  });

  it('refuses a wrong type, an empty file and a file over 5 MB at once', async () => {
    const wrong = await upload(c, 'x', { name: 'q.txt' });
    expect([wrong.statusCode, errorCode(wrong)]).toEqual([400, 'unsupported_file']);
    const empty = await upload(c, '');
    expect([empty.statusCode, errorCode(empty)]).toEqual([400, 'empty_file']);
    const big = await upload(c, Buffer.alloc(5 * 1024 * 1024 + 1, 97));
    expect(big.statusCode).toBe(413);
  });
});

describe('idempotency, atomicity, crashes', () => {
  it('one request key is one import', async () => {
    const key = newId();
    const content = fileOf([tf('Only once')]);
    const [first, twin] = await Promise.all([
      upload(c, content, { key }),
      upload(c, content, { key }),
    ]);
    const id = ok(first).id as string;
    expect(ok(twin).id).toBe(id);
    expect(ok(await upload(c, content, { key })).id).toBe(id);
    expect(await jobCount(id)).toBe(1);

    const other = await upload(c, fileOf([tf('Another file')]), { key });
    expect([other.statusCode, errorCode(other)]).toEqual([409, 'request_key_reused']);
    const busy = await upload(c, content);
    expect([busy.statusCode, errorCode(busy)]).toEqual([409, 'import_in_progress']);
    ok(await c.post(`${base()}/${id}/cancel`));
    // the cancelled import's job finds nothing to do
    expect(await work(id)).toEqual({ cancelled: 1 });
  });

  it('continues after a crash between two batches, and no row is staged twice', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => tf(`Resume ${i}`));
    const imp = ok(await upload(c, fileOf(rows)));
    let checks = 0;
    const stopsAfterOneBatch = {
      get aborted() {
        checks++;
        return checks > 1;
      },
    };
    await expect(work(imp.id, { signal: stopsAfterOneBatch })).rejects.toThrow(/continues later/);
    expect(await get(imp.id)).toMatchObject({ status: 'validating', processedRows: 500 });
    const firstIds = await owner.query(
      'SELECT question_id FROM lms.question_bulk_rows WHERE import_id = $1 ORDER BY row_no',
      [imp.id],
    );

    await work(imp.id, { attempt: 2 });
    expect(await get(imp.id)).toMatchObject({ status: 'validated', totalRows: 1200 });
    const all = await owner.query(
      'SELECT question_id FROM lms.question_bulk_rows WHERE import_id = $1 ORDER BY row_no',
      [imp.id],
    );
    expect(all.rows).toHaveLength(1200);
    expect(all.rows.slice(0, 500)).toEqual(firstIds.rows);
    ok(await c.post(`${base()}/${imp.id}/cancel`));
  });

  it('a commit that fails creates nothing; the last attempt marks the import failed', async () => {
    const before = await questionCount();
    const imp = ok(await upload(c, fileOf([tf('Atomic 1'), tf('Atomic 2', { tags: 'boom' })])));
    await work(imp.id);
    ok(await c.post(`${base()}/${imp.id}/confirm`));
    await owner.query(`
      CREATE FUNCTION lms.test_boom() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN IF NEW.tag = 'boom' THEN RAISE EXCEPTION 'boom'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER test_boom BEFORE INSERT ON lms.question_tags FOR EACH ROW EXECUTE FUNCTION lms.test_boom()`);
    try {
      await expect(work(imp.id)).rejects.toThrow();
      expect(await questionCount()).toBe(before);
      expect((await get(imp.id)).status).toBe('committing');
      await expect(work(imp.id, { attempt: 3 })).rejects.toThrow();
      expect(await get(imp.id)).toMatchObject({ status: 'failed', createdCount: 0 });
      expect(await questionCount()).toBe(before);
    } finally {
      await owner.query(
        'DROP TRIGGER test_boom ON lms.question_tags; DROP FUNCTION lms.test_boom()',
      );
    }
    // the same file can be tried again
    expect(
      await importAll(fileOf([tf('Atomic 1'), tf('Atomic 2', { tags: 'boom' })])),
    ).toMatchObject({ status: 'applied', createdCount: 2 });
  });
});

describe('skills, access and housekeeping', () => {
  it('tags skills only for someone who may manage skills, and only existing ones', async () => {
    ok(await admin.post('/skills/defaults'));
    const skill = (ok(await admin.get('/skills')).items as Json[])[0]!;
    const content = fileOf([tf('Tagged', { skills: `${skill.key}:3` })]);

    const refused = ok(await upload(c, content));
    await work(refused.id);
    const errors = ok(await c.get(`${base()}/${refused.id}/errors`));
    expect(errors.items[0].errors[0]).toMatchObject({ column: 'skills' });
    ok(await c.post(`${base()}/${refused.id}/cancel`));

    // an administrator who also teaches the course has both permissions
    ok(
      await admin.post(`/offerings/${e.offeringId}/participants`, {
        userId: A.adminUserId,
        participation: 'instructor',
      }),
    );
    const unknown = ok(await upload(admin, fileOf([tf('Tagged', { skills: 'no-such-skill' })])));
    await work(unknown.id);
    expect((await get(unknown.id)).invalidRows).toBe(1);
    ok(await admin.post(`${base()}/${unknown.id}/cancel`));

    const imp = ok(await upload(admin, content));
    await work(imp.id);
    ok(await admin.post(`${base()}/${imp.id}/confirm`));
    await work(imp.id);
    const tagged = await owner.query(
      `SELECT st.skill_id, st.weight FROM lms.skill_tags st
        WHERE st.target_kind = 'question'
          AND st.target_id IN (SELECT question_id FROM lms.question_bulk_rows WHERE import_id = $1)`,
      [imp.id],
    );
    expect(tagged.rows).toEqual([{ skill_id: skill.id, weight: 3 }]);
  });

  it('is closed to the other college and to a learner', async () => {
    const imp = ok(await upload(c, fileOf([tf('Private to college A')])));
    await work(imp.id);
    const outsider = await loginAs(t, B.host, B.adminEmail);
    for (const [method, path] of [
      ['GET', ''],
      ['GET', '/errors'],
      ['GET', '/errors.csv'],
      ['POST', '/confirm'],
      ['POST', '/cancel'],
    ] as const) {
      const res = await outsider.request(method, `${base()}/${imp.id}${path}`);
      expect(res.statusCode, `${method} ${path}`).toBe(404);
    }
    // college B's tenant context sees no row at all
    const seen = await t.db.withTenant(B.tenantId, async (tx) => {
      const r = await tx.execute(
        'SELECT (SELECT count(*) FROM lms.question_bulk_imports) + (SELECT count(*) FROM lms.question_bulk_rows) AS n',
      );
      return Number((r.rows[0] as Json).n);
    });
    expect(seen).toBe(0);
    // and a worker job of college B does not touch it
    await t.app.modules.handlers['questions.bulk']!.run(
      { importId: imp.id },
      { ...jobCtx(), tenantId: B.tenantId },
    );
    expect((await get(imp.id)).status).toBe('validated');
    ok(await c.post(`${base()}/${imp.id}/cancel`));
    // neither the file's text nor its rows reach a log line
    const lines = [t, ...extra].flatMap((a) => a.logs);
    expect(JSON.stringify(lines)).not.toContain('Private to college A');
    // the job says that it started and what it did, with counts and a duration
    const said = lines.filter((l) => l.op === 'questions.bulk');
    expect(said.map((l) => l.phase)).toEqual(expect.arrayContaining(['start', 'finish']));
    expect(said.find((l) => l.phase === 'finish' && l.step === 'validating')).toMatchObject({
      rows: expect.any(Number),
      invalid: expect.any(Number),
      durationMs: expect.any(Number),
    });
    expect(JSON.stringify(said)).not.toMatch(/https?:|@/);
  });

  it('cancels what nobody confirmed after 7 days and drops staged rows 7 days after the end', async () => {
    const imp = ok(await upload(c, fileOf([tf('Left behind')])));
    await work(imp.id);
    const created = (
      await owner.query('SELECT created_at FROM lms.question_bulk_imports WHERE id = $1', [imp.id])
    ).rows[0].created_at as Date;
    const day = 86_400_000;
    const purge = (at: number) =>
      owner.query('SELECT * FROM lms.question_bulk_purge($1)', [new Date(at).toISOString()]);
    const status = async () => (await get(imp.id)).status;
    const staged = () =>
      one('SELECT count(*) AS n FROM lms.question_bulk_rows WHERE import_id = $1', [imp.id]);

    // the column keeps microseconds, a Date milliseconds: one millisecond either side of the boundary
    await purge(created.getTime() + 7 * day - 1);
    expect(await status()).toBe('validated');
    const cancelledAt = created.getTime() + 7 * day + 1;
    await purge(cancelledAt);
    expect(await status()).toBe('cancelled');
    expect(await staged()).toBe(1);
    await purge(cancelledAt + 7 * day - 1000);
    expect(await staged()).toBe(1);
    await purge(cancelledAt + 7 * day);
    expect(await staged()).toBe(0);
    expect(await status()).toBe('cancelled');

    const result = await t.app.modules.handlers['questions.purge_bulk_imports']!.run({}, jobCtx());
    expect(result).toMatchObject({ filesRemoved: expect.any(Number) });
  });
});
