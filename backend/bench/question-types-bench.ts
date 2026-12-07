import { createHash, randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import pg from 'pg';
import { buildApp } from '../src/app';
import { loadDotEnv, parseApiEnv, parseOwnerEnv, resolvePoolMax } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import { newId } from '../src/core/uuid';
import { createDb } from '../src/db/client';
import { connectionConfig } from '../src/db/connection';
import { deleteTenantCascade } from '../src/db/dev-cleanup';
import { BULK_COLUMNS } from '../src/modules/questions/questions.bulk';

// Step 15 B benchmark (docs/benchmarks.md, "Step 15 B"): the bulk import of 5,000 rows (the upload request, the check, the commit,
// the longest the event loop was held), then hand-in of a 50-question paper of the new types next to one of true / false
// questions. A throwaway college without statistics on the question and exam tables, deleted in a `finally` block.
//
//   DATABASE_URL=<owner url of a MIGRATED database> DATABASE_APP_URL=<app url of the same> pnpm --filter @lms/backend run bench:question-types
//   BENCH_ROWS (5000), BENCH_LEARNERS (300)

const ROWS = Number(process.env.BENCH_ROWS ?? 5000);
const LEARNERS = Number(process.env.BENCH_LEARNERS ?? 300);
const PER_PAPER = 50;
const TABLES = [
  'questions',
  'question_versions',
  'question_tags',
  'question_bulk_rows',
  'attempts',
  'attempt_questions',
];

const ms = (t0: number) => Math.round(performance.now() - t0);
const pct = (xs: number[], p: number) =>
  Math.round([...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)] ?? 0);

async function main(): Promise<void> {
  loadDotEnv();
  const ownerEnv = parseOwnerEnv();
  const owner = new pg.Client(
    connectionConfig(ownerEnv.DATABASE_URL, ownerEnv.DB_SSL, ownerEnv.DB_SSL_CA),
  );
  await owner.connect();
  const suffix = randomBytes(4).toString('hex');
  const slug = `bench-${suffix}`;
  const host = `${slug}.localhost`;
  const tenantId = newId();
  let app: ReturnType<typeof buildApp> | undefined;
  let db: ReturnType<typeof createDb> | undefined;
  try {
    for (const t of TABLES)
      await owner.query(`ALTER TABLE lms.${t} SET (autovacuum_enabled = false)`);

    // ------------------------------------------------------------------ the college: one instructor, LEARNERS learners
    await owner.query('BEGIN');
    await owner.query('INSERT INTO lms.tenants (id, slug, name) VALUES ($1, $2, $3)', [
      tenantId,
      slug,
      `Bench ${suffix}`,
    ]);
    const people = Array.from({ length: LEARNERS + 1 }, (_, i) => ({
      userId: newId(),
      token: randomBytes(32).toString('base64url'),
      email: `p${i}@${slug}.test`,
    }));
    const ids = people.map((p) => p.userId);
    await owner.query(
      "INSERT INTO lms.users (id, email, display_name) SELECT x.id, x.email, 'Bench' FROM unnest($1::uuid[], $2::text[]) x(id, email)",
      [ids, people.map((p) => p.email)],
    );
    await owner.query(
      "INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role, status) SELECT lms.uuid_v7(), $1, x, 'member', 'active' FROM unnest($2::uuid[]) x",
      [tenantId, ids],
    );
    await owner.query(
      `INSERT INTO lms.sessions (id, token_hash, user_id, tenant_id, idle_expires_at, absolute_expires_at)
       SELECT lms.uuid_v7(), decode(x.h, 'hex'), x.uid, $1, now() + interval '1 day', now() + interval '2 days'
         FROM unnest($2::text[], $3::uuid[]) AS x(h, uid)`,
      [tenantId, people.map((p) => createHash('sha256').update(p.token).digest('hex')), ids],
    );
    const [yearId, termId, courseId, offeringId, moduleId] = Array.from({ length: 5 }, newId);
    const items = { plain: newId(), parts: newId() };
    await owner.query(
      "INSERT INTO lms.academic_years (id, tenant_id, label, start_date, end_date) VALUES ($1, $2, 'B', '2026-06-01', '2027-05-31')",
      [yearId, tenantId],
    );
    await owner.query(
      "INSERT INTO lms.terms (id, tenant_id, academic_year_id, name, start_date, end_date) VALUES ($1, $2, $3, 'T1', '2026-06-01', '2026-11-30')",
      [termId, tenantId, yearId],
    );
    await owner.query(
      "INSERT INTO lms.courses (id, tenant_id, code, title) VALUES ($1, $2, 'BENCH', 'Bench')",
      [courseId, tenantId],
    );
    await owner.query(
      "INSERT INTO lms.course_offerings (id, tenant_id, course_id, term_id, status) VALUES ($1, $2, $3, $4, 'published')",
      [offeringId, tenantId, courseId, termId],
    );
    await owner.query(
      `INSERT INTO lms.course_participants (id, tenant_id, offering_id, membership_id, participation, source)
       SELECT lms.uuid_v7(), m.tenant_id, $2, m.id,
              CASE WHEN m.user_id = $3 THEN 'instructor' ELSE 'learner' END::lms.participation_type, 'manual'
         FROM lms.tenant_memberships m WHERE m.tenant_id = $1`,
      [tenantId, offeringId, ids[0]],
    );
    await owner.query(
      "INSERT INTO lms.content_modules (id, tenant_id, offering_id, title, position, published) VALUES ($1, $2, $3, 'Exams', 'm1', true)",
      [moduleId, tenantId, offeringId],
    );
    for (const [tag, id] of Object.entries(items))
      await owner.query(
        `INSERT INTO lms.content_items (id, tenant_id, offering_id, module_id, kind, title, position, published, completion)
         VALUES ($1, $2, $3, $4, 'assessment', $5::text, $5::text, true, 'on_submit')`,
        [id, tenantId, offeringId, moduleId, tag],
      );
    await owner.query('COMMIT');

    const env = parseApiEnv({
      MFA_ENFORCEMENT: 'off',
      ...process.env,
      LOG_LEVEL: 'silent',
      RATE_LIMIT_MAX: '10000000',
    });
    db = createDb({
      url: env.DATABASE_APP_URL,
      ssl: env.DB_SSL,
      sslCa: env.DB_SSL_CA,
      max: resolvePoolMax(env),
      applicationName: 'lms-bench-question-types',
    });
    app = buildApp({ env, db, logger: createLogger(env) });
    await app.ready();
    const api = app;
    const call = async (
      who: number,
      method: 'GET' | 'POST' | 'PUT',
      url: string,
      payload?: object | Buffer,
      type = 'application/json',
    ) => {
      const res = await api.inject({
        method,
        url: `/api${url}`,
        headers: {
          host,
          origin: `http://${host}`,
          'x-requested-with': 'lms',
          cookie: `sid=${people[who]?.token}`,
          ...(payload ? { 'content-type': type } : {}),
        },
        ...(payload ? { payload } : {}),
      });
      if (res.statusCode >= 300) throw new Error(`${method} ${url}: ${res.statusCode} ${res.body}`);
      return res;
    };

    // ------------------------------------------------------------------ 1. the import
    const row = (cells: Record<string, string>) =>
      BULK_COLUMNS.map((c) => `"${cells[c] ?? ''}"`).join(',');
    const lines = [BULK_COLUMNS.join(',')];
    for (let i = 0; i < ROWS; i++) {
      const common = { question: `Question ${i}` };
      const kind = i % 4;
      lines.push(
        row(
          kind === 0
            ? { ...common, type: 'true_false', correct: 'true', tags: 'plain' }
            : kind === 1
              ? {
                  ...common,
                  type: 'matching',
                  option_a: 'a|1',
                  option_b: 'b|2',
                  option_c: 'c|3',
                  option_d: 'd|4',
                  partial_credit: 'yes',
                  tags: 'parts',
                }
              : kind === 2
                ? {
                    ...common,
                    type: 'ordering',
                    option_a: 'one',
                    option_b: 'two',
                    option_c: 'three',
                    option_d: 'four',
                    partial_credit: 'yes',
                    tags: 'parts',
                  }
                : {
                    ...common,
                    type: 'fill_blank',
                    option_a: 'x|y',
                    option_b: 'z',
                    partial_credit: 'yes',
                    tags: 'parts',
                  },
        ),
      );
    }
    const file = lines.join('\r\n');
    const boundary = '----bench';
    const body = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="q.csv"\r\nContent-Type: text/csv\r\n\r\n${file}\r\n--${boundary}--\r\n`,
    );
    const imports = `/courses/${courseId}/question-bulk-imports`;
    const handler = api.modules.handlers['questions.bulk'];
    if (!handler) throw new Error('no handler');
    const work = (importId: string) =>
      handler.run(
        { importId },
        {
          jobId: 'bench',
          queue: 'questions.bulk',
          tenantId,
          attempt: 1,
          maxAttempts: 3,
          signal: new AbortController().signal,
        },
      );
    let t0 = performance.now();
    const imp = (
      await call(
        0,
        'POST',
        `${imports}?requestKey=${newId()}`,
        body,
        `multipart/form-data; boundary=${boundary}`,
      )
    ).json() as { id: string };
    console.log(
      `## import of ${ROWS} rows (${Math.round(file.length / 1024)} KB CSV), no statistics`,
    );
    console.log(`   upload request: ${ms(t0)} ms`);
    for (const phase of ['check', 'commit']) {
      if (phase === 'commit') await call(0, 'POST', `${imports}/${imp.id}/confirm`);
      const loop = monitorEventLoopDelay({ resolution: 5 });
      loop.enable();
      t0 = performance.now();
      await work(imp.id);
      loop.disable();
      console.log(
        `   ${phase} job: ${ms(t0)} ms; longest event-loop delay ${Math.round(loop.max / 1e6)} ms`,
      );
    }
    const done = (await call(0, 'GET', `${imports}/${imp.id}`)).json() as {
      status: string;
      createdCount: number;
    };
    if (done.status !== 'applied' || done.createdCount !== ROWS)
      throw new Error(`import ended ${done.status} with ${done.createdCount}`);

    // ------------------------------------------------------------------ 2. hand-in
    for (const [tag, id] of Object.entries(items)) {
      await owner.query(
        "UPDATE lms.assessments SET kind = 'exam', time_limit_minutes = 60 WHERE tenant_id = $1 AND item_id = $2",
        [tenantId, id],
      );
      await owner.query(
        `INSERT INTO lms.assessment_slots (tenant_id, assessment_item_id, position, kind, tag, difficulty, count, points)
         VALUES ($1, $2, 1, 'pool', $3, 'medium', $4, 2)`,
        [tenantId, id, tag, PER_PAPER],
      );
    }
    type Q = {
      position: number;
      type: string;
      options?: { id: string }[];
      targets?: { id: string }[];
      blanks?: { id: string }[];
    };
    const answerOf = (q: Q) => {
      if (q.type === 'true_false') return { c: [q.options?.[0]?.id] };
      if (q.type === 'matching')
        return {
          m: Object.fromEntries((q.options ?? []).map((o, i) => [o.id, q.targets?.[i]?.id])),
        };
      if (q.type === 'ordering') return { s: (q.options ?? []).map((o) => o.id) };
      return { b: Object.fromEntries((q.blanks ?? []).map((b) => [b.id, 'X '])) };
    };
    const O = `/offerings/${offeringId}`;
    for (const [tag, id] of Object.entries(items)) {
      const times = { start: [] as number[], save: [] as number[], submit: [] as number[] };
      for (let who = 1; who <= LEARNERS; who++) {
        t0 = performance.now();
        const { attemptId } = (await call(who, 'POST', `${O}/items/${id}/attempts`)).json();
        times.start.push(performance.now() - t0);
        const paper = (await call(who, 'GET', `${O}/attempts/${attemptId}`)).json() as {
          questions: Q[];
        };
        if (paper.questions.length !== PER_PAPER) throw new Error('short paper');
        t0 = performance.now();
        await call(who, 'PUT', `${O}/attempts/${attemptId}/answers`, {
          answers: paper.questions.map((q) => ({
            position: q.position,
            answer: answerOf(q),
            rev: 1,
            at: 1,
          })),
          events: [],
        });
        times.save.push(performance.now() - t0);
        t0 = performance.now();
        const sub = (await call(who, 'POST', `${O}/attempts/${attemptId}/submit`)).json();
        times.submit.push(performance.now() - t0);
        if (sub.status !== 'graded') throw new Error(`submitted as ${sub.status}`);
      }
      console.log(
        `## ${LEARNERS} hand-ins one after another, ${PER_PAPER} questions: ${tag === 'plain' ? 'true / false' : 'matching, ordering, fill in the blanks'}`,
      );
      for (const [name, xs] of Object.entries(times))
        console.log(`   ${name}: p50 ${pct(xs, 0.5)} ms, p95 ${pct(xs, 0.95)} ms`);
    }
  } finally {
    await app?.close().catch(() => undefined);
    await db?.close?.().catch(() => undefined);
    try {
      await owner.query('ROLLBACK').catch(() => undefined);
      await owner.query('BEGIN');
      await deleteTenantCascade(owner, tenantId);
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK').catch(() => undefined);
      console.error(`cleanup failed (${String(err)})`);
    }
    for (const t of TABLES)
      await owner.query(`ALTER TABLE lms.${t} RESET (autovacuum_enabled)`).catch(() => undefined);
    await owner.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
