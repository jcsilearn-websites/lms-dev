// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { LlmProviderError, type MockProvider } from '../src/core/llm';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { newId } from '../src/core/uuid';
import { BIM, makeZip, project } from '../src/modules/ailab/__tests__/zip-fixture';
import { makeApp, type TestApp } from './app';
import { type TestClient, withApiPrefix } from './client';
import { type Json, loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// AI Skills Lab, hostile input (step 16 audit): input that passes the schema, or nearly, must get a plain 4xx or a result, never a 500
// and never a hang. NUL and lone surrogates, blank text, wrong-typed record values, multi-byte answers at the declared limits, hostile
// project files, hostile model replies.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
let corpus = '';
let dataCh = '';
let secCh = '';
let promptCh = '';

const body = (r: { body: string }): Json => JSON.parse(r.body);
const key = () => newId().replace(/-/g, '').slice(0, 24);
const NUL = '\u0000';
const LONE = '\ud800';
const BASE = { chunkSize: 600, overlap: 50, topK: 3 };
const mock = () => t.app.modules.ailab.guard.provider as MockProvider;

const upload = (c: TestClient, url: string, filename: string, data: Buffer) => {
  const boundary = `----ailab${key()}`;
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${filename}"\r\ncontent-type: application/octet-stream\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return t.app.inject({
    method: 'POST',
    url: withApiPrefix(url),
    headers: {
      host: c.host,
      origin: `http://${c.host}`,
      'x-requested-with': 'lms',
      cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload,
  });
};
const check = (entries: Parameters<typeof makeZip>[0]) =>
  upload(member, '/ailab/data/project-check', 'p.zip', makeZip(entries));

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'abz-a');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  const one = async (sql: string) => (await owner.query(sql, [A.tenantId])).rows[0].id as string;
  corpus = await one('SELECT id FROM lms.ailab_corpora WHERE tenant_id = $1');
  dataCh = await one('SELECT id FROM lms.ailab_data_challenges WHERE tenant_id = $1 LIMIT 1');
  secCh = await one(
    "SELECT id FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND kind = 'logs'",
  );
  promptCh = await one(
    "SELECT id FROM lms.ailab_prompt_challenges WHERE tenant_id = $1 AND kind = 'transform' ORDER BY title LIMIT 1",
  );
  await owner.query("UPDATE lms.ailab_data_challenges SET status = 'published'");
  await owner.query("UPDATE lms.ailab_security_challenges SET status = 'published'");
  await owner.query("UPDATE lms.ailab_prompt_challenges SET status = 'published'");
  [admin, member] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
  ]);
  expect((await admin.patch('/ailab/settings', { enabled: true })).statusCode).toBe(200);
  expect((await member.post('/ailab/security/rules', { version: 1 })).statusCode).toBe(200);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(async () => {
  mock().reset();
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
  await owner.query('DELETE FROM lms.ailab_data_attempts');
  await owner.query('DELETE FROM lms.ailab_data_attempt_counters');
  await owner.query('DELETE FROM lms.ailab_security_attempts');
  await owner.query('DELETE FROM lms.ailab_security_attempt_counters');
  await owner.query('DELETE FROM lms.ailab_project_checks');
  await owner.query('DELETE FROM lms.ailab_prompt_run_cases');
  await owner.query('DELETE FROM lms.ailab_prompt_runs');
});

const expect400 = async (r: { statusCode: number; body: string }) => {
  expect(r.statusCode, r.body).toBe(400);
};

describe('text a database cannot hold is a 400, never a 500', () => {
  for (const [name, bad] of [
    ['NUL', `a${NUL}b`],
    ['a lone surrogate', `a${LONE}b`],
  ] as const) {
    it(`${name}: learner routes`, async () => {
      await expect400(
        await member.post('/ailab/llm/sample', { prompt: bad, temperature: 0, runs: 1 }),
      );
      await expect400(
        await member.post(`/ailab/rag/corpora/${corpus}/ask`, { question: bad, ...BASE }),
      );
      await expect400(
        await member.post(`/ailab/prompt/challenges/${promptCh}/runs`, {
          promptText: bad,
          requestKey: key(),
        }),
      );
      await expect400(
        await member.post(`/ailab/data/challenges/${dataCh}/attempts`, {
          answers: { top_region: bad },
          requestKey: key(),
        }),
      );
      await expect400(
        await member.post(`/ailab/security/challenges/${secCh}/attempts`, {
          answers: { ssh_attacker_ip: bad },
          requestKey: key(),
        }),
      );
    });
    it(`${name}: staff routes`, async () => {
      await expect400(await admin.post('/ailab/manage/corpora', { title: bad }));
      await expect400(
        await admin.post(`/ailab/manage/corpora/${corpus}/documents`, { title: 'x', body: bad }),
      );
      await expect400(await admin.patch(`/ailab/manage/data/challenges/${dataCh}`, { title: bad }));
    });
  }
  it('an uploaded document with NUL bytes', async () => {
    const r = await upload(
      admin,
      `/ailab/manage/corpora/${corpus}/documents/upload`,
      'a.txt',
      Buffer.from('hello\u0000world'),
    );
    expect(r.statusCode, r.body).toBe(400);
  });
});

describe('upload names', () => {
  it('a file whose name is only blanks gets a default title', async () => {
    const r = await upload(
      admin,
      `/ailab/manage/corpora/${corpus}/documents/upload`,
      '  .txt',
      Buffer.from('x y'),
    );
    expect(r.statusCode, r.body).toBe(201);
    expect(body(r).title).toBe('Document');
  });
});

describe('blank text is a 400, never a stored blank or a 500', () => {
  const blank = ' \n\t ';
  it('staff and learner fields', async () => {
    await expect400(await admin.post('/ailab/manage/corpora', { title: blank }));
    await expect400(await admin.patch(`/ailab/manage/corpora/${corpus}`, { title: blank }));
    await expect400(
      await admin.post(`/ailab/manage/corpora/${corpus}/documents`, { title: blank, body: 'x' }),
    );
    await expect400(
      await admin.post(`/ailab/manage/corpora/${corpus}/documents`, { title: 'x', body: blank }),
    );
    await expect400(
      await admin.post(`/ailab/manage/corpora/${corpus}/gold`, {
        question: blank,
        expectedSnippet: 'x',
        visible: true,
      }),
    );
    await expect400(
      await admin.post(`/ailab/manage/corpora/${corpus}/gold`, {
        question: 'x',
        expectedSnippet: blank,
        visible: true,
      }),
    );
    await expect400(
      await admin.post('/ailab/manage/prompt/challenges', {
        kind: 'transform',
        title: blank,
        taskSpec: 'x',
        targetTokens: 100,
        mode: 'exact',
      }),
    );
    await expect400(
      await admin.post('/ailab/manage/prompt/challenges', {
        kind: 'transform',
        title: 'x',
        taskSpec: blank,
        targetTokens: 100,
        mode: 'exact',
      }),
    );
    await expect400(await admin.patch(`/ailab/manage/data/challenges/${dataCh}`, { title: blank }));
    await expect400(
      await member.post('/ailab/llm/sample', { prompt: blank, temperature: 0, runs: 1 }),
    );
    await expect400(
      await member.post(`/ailab/rag/corpora/${corpus}/ask`, { question: blank, ...BASE }),
    );
    expect(mock().calls).toHaveLength(0);
  });
});

describe('record bodies', () => {
  it('a key outside the pattern with a non-string value is a 400', async () => {
    for (const [url, ch] of [
      ['data', dataCh],
      ['security', secCh],
    ] as const) {
      for (const answers of [{ 'NOT A KEY': 5 }, { Q1: {} }, { 'x y': null }]) {
        const r = await member.post(`/ailab/${url}/challenges/${ch}/attempts`, {
          answers,
          requestKey: key(),
        });
        expect(r.statusCode, `${url} ${JSON.stringify(answers)} ${r.body}`).toBe(400);
      }
    }
  });
  it('every answer at the declared limit in a multi-byte script is accepted', async () => {
    // Tamil, 3 bytes a character, varied so that TOAST cannot compress it away
    let seed = 7;
    const long = () =>
      Array.from({ length: 200 }, () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return String.fromCharCode(0x0b85 + (seed % 50));
      }).join('');
    const ids = body(await member.get(`/ailab/data/challenges/${dataCh}`)).questions.map(
      (q: Json) => q.id,
    ) as string[];
    const r = await member.post(`/ailab/data/challenges/${dataCh}/attempts`, {
      answers: Object.fromEntries(ids.map((i) => [i, long()])),
      requestKey: key(),
    });
    expect(r.statusCode, r.body).toBe(200);
    const sec = body(await member.get(`/ailab/security/challenges/${secCh}`)).questions.map(
      (q: Json) => q.id,
    ) as string[];
    const s = await member.post(`/ailab/security/challenges/${secCh}/attempts`, {
      answers: Object.fromEntries(sec.map((i) => [i, long()])),
      requestKey: key(),
    });
    expect(s.statusCode, s.body).toBe(200);
  });
});

describe('hostile model replies', () => {
  const nasty = { text: `ok ${NUL} ${LONE} end`, inputTokens: 1, outputTokens: 1 };
  it('a reply with NUL is stored cleaned and answered, not a 500', async () => {
    mock().script(nasty);
    const r = await member.post(`/ailab/rag/corpora/${corpus}/ask`, {
      question: 'What is the penalty for an overdue library book? (nul)',
      ...BASE,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(body(r).answer).not.toContain(NUL);
  });
  it('a prompt run whose model answers with NUL still finishes', async () => {
    mock().script(...Array.from({ length: 12 }, () => nasty));
    const start = await member.post(`/ailab/prompt/challenges/${promptCh}/runs`, {
      promptText: 'Reply with a null byte',
      requestKey: key(),
    });
    expect(start.statusCode, start.body).toBe(202);
    const runId = body(start).run.id as string;
    await t.app.modules.ailab.promptService.processRun(A.tenantId, runId);
    expect(body(await member.get(`/ailab/prompt/runs/${runId}`)).status).toBe('done');
  });
});

describe('hostile project files are a report, never a 500 or a hang', () => {
  const cases: [string, Parameters<typeof project>[0]][] = [
    ['model.bim is null', { model: { bim: 'null' } }],
    ['model.bim is a number', { model: { bim: '5' } }],
    ['tables is an object', { model: { bim: '{"model":{"tables":{}}}' } }],
    ['a table is null', { model: { bim: '{"model":{"tables":[null]}}' } }],
    ['measures is a number', { model: { bim: '{"model":{"tables":[{"measures":3}]}}' } }],
    ['relationships has null', { model: { bim: '{"model":{"relationships":[null]}}' } }],
    [
      'report.json has null sections',
      { report: { 'report.json': '{"sections":[null,{"visualContainers":5}]}' } },
    ],
    [
      'report.json containers are null',
      { report: { 'report.json': '{"sections":[{"visualContainers":[null]}]}' } },
    ],
    ['a visual file is null', { report: { 'definition/pages/p/visuals/v/visual.json': 'null' } }],
    [
      'a visual type of a megabyte',
      {
        report: {
          'definition/pages/p/visuals/v/visual.json': JSON.stringify({
            visual: { visualType: 'x'.repeat(1_000_000) },
          }),
        },
      },
    ],
    [
      'forty measures in a three-byte script',
      {
        model: {
          bim: BIM({
            tables: [
              {
                name: 'அ'.repeat(100),
                measures: Array.from({ length: 40 }, () => ({
                  name: 'ஆ'.repeat(100),
                  expression: 'இ'.repeat(400),
                })),
              },
            ],
          }),
        },
      },
    ],
    [
      'names with NUL',
      {
        model: {
          bim: JSON.stringify({
            model: { tables: [{ name: `a${NUL}`, measures: [{ name: LONE, expression: NUL }] }] },
          }),
        },
      },
    ],
    [
      'a million unterminated comment openers in DAX',
      {
        model: {
          bim: JSON.stringify({
            model: {
              tables: [{ name: 'T', measures: [{ name: 'm', expression: '/* '.repeat(600_000) }] }],
            },
          }),
        },
      },
    ],
    [
      'a TMDL file of a million short lines',
      { model: { 'definition/tables/T.tmdl': `table T\n${'\tx\n'.repeat(1_000_000)}` } },
    ],
  ];
  for (const [name, o] of cases) {
    it(name, { timeout: 20_000 }, async () => {
      const r = await check(project(o));
      expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    });
  }
});

describe('caps and partial results', () => {
  it('two teachers adding the 100th test question: one gets a 409, never 101', async () => {
    const full = body(await admin.post('/ailab/manage/corpora', { title: 'Cap' })).id as string;
    const add = `INSERT INTO lms.ailab_gold_questions (id, tenant_id, corpus_id, question, expected_snippet, visible, created_at, updated_at)
                 VALUES ($1, $2, $3, 'q', 's', true, now(), now())`;
    for (let i = 0; i < 99; i++) await owner.query(add, [newId(), A.tenantId, full]);
    const other = await owner.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT 1 FROM lms.ailab_corpora WHERE id = $1 FOR NO KEY UPDATE', [full]);
      await other.query(add, [newId(), A.tenantId, full]);
      let done = false;
      const pending = admin
        .post(`/ailab/manage/corpora/${full}/gold`, {
          question: 'one more?',
          expectedSnippet: 'x',
          visible: true,
        })
        .finally(() => {
          done = true;
        });
      for (let i = 0; i < 200 && !done; i++) {
        const w = await owner.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        if (w.rowCount) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect(done, 'the request did not wait for the other writer').toBe(false);
      await other.query('COMMIT');
      expect((await pending).statusCode).toBe(409);
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
  });

  it('sampling: the model failing on the second run keeps the first answer and says why', async () => {
    mock().script(
      { text: 'first', inputTokens: 1, outputTokens: 1 },
      { fail: new LlmProviderError('rejected', 400) },
    );
    const r = await member.post('/ailab/llm/sample', {
      prompt: `partial ${key()}`,
      temperature: 1,
      runs: 3,
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(body(r)).toMatchObject({ callsUsed: 1, stopped: 'unavailable' });
  });
});
