import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// QUERY BUDGETS of step 16 part 1 (see query-budget.test.ts for the rules). Each number is the MEASURED count and the ceiling.
// The usual floor is 4 (session lookup, BEGIN with the tenant, one statement, COMMIT). This module pays more, on purpose, and says why:
//   - EVERY route of the lab first runs the gate statement (is this an active member, is the lab switched on, the caps): +1, so a plain
//     read is 5. It is one small statement and the only place the rule "permission AND college switch" lives (fusing it into each
//     read is listed in docs/post-launch.md);
//   - a corpus read (learner or staff) then reads the documents and / or the test questions in their own statements (staff detail 7);
//   - evaluate reads corpus, gold, documents, then writes the run (8); the leaderboard reads who may look, then the ranking (6);
//   - ask on a miss is THREE transactions around the model call, which holds no connection: corpus read (4 + 1), gate with cache probe and
//     budget reservation (3), then cache put + call log + usage month + kept question (3), plus the lookup: 14. A hit skips the
//     model call and pays 10. A sample run is the gate and the result: 9;
//   - a settings read is 4, a PATCH locks, reads, writes and audits (7), like the other settings.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
let corpus: string;
const over: string[] = [];
const params = { chunkSize: 800, overlap: 50, topK: 3 };

const run = async (
  name: string,
  fn: () => Promise<{ statusCode: number; body: string }>,
  max: number,
) => {
  t.statements.reset();
  const r = await fn();
  expect(r.statusCode, `${name}: ${r.body}`).toBeLessThan(300);
  await t.app.modules.background.drain();
  const s = t.statements.statements;
  process.stdout.write(`ROUND-TRIPS ${name}: ${s.length} (budget ${max})\n`);
  if (s.length > max)
    over.push(
      `${name} used ${s.length} (budget ${max}):\n  ${s.map((x) => x.replace(/\s+/g, ' ').slice(0, 90)).join('\n  ')}`,
    );
};

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'ail-bud');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  corpus = (
    await owner.query('SELECT id FROM lms.ailab_corpora WHERE tenant_id = $1', [A.tenantId])
  ).rows[0].id;
  [admin, member] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
  ]);
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(() => {
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
});

describe('AI Skills Lab round trips', () => {
  it('stays inside the budgets', async () => {
    await run('GET /ailab/status', () => member.get('/ailab/status'), 5);
    await run('GET /ailab/rag/corpora', () => member.get('/ailab/rag/corpora'), 5);
    await run('GET /ailab/rag/corpora/:id', () => member.get(`/ailab/rag/corpora/${corpus}`), 5);
    await run(
      'POST evaluate',
      () => member.post(`/ailab/rag/corpora/${corpus}/evaluate`, params),
      8,
    );
    await run('GET leaderboard', () => member.get(`/ailab/rag/corpora/${corpus}/leaderboard`), 6);
    const ask = { question: 'What are the library hours on Saturday?', ...params };
    await run('POST ask (miss)', () => member.post(`/ailab/rag/corpora/${corpus}/ask`, ask), 14);
    await run(
      'POST ask (cache hit)',
      () => member.post(`/ailab/rag/corpora/${corpus}/ask`, ask),
      10,
    );
    await run(
      'POST sample (1 run)',
      () => member.post('/ailab/llm/sample', { prompt: 'Name a colour.', temperature: 1, runs: 1 }),
      9,
    );
    await run('GET /ailab/settings', () => admin.get('/ailab/settings'), 4);
    await run('PATCH /ailab/settings', () => admin.patch('/ailab/settings', { enabled: true }), 7);
    await run('GET manage corpora', () => admin.get('/ailab/manage/corpora'), 5);
    await run('GET manage corpus', () => admin.get(`/ailab/manage/corpora/${corpus}`), 7);
    expect(over, over.join('\n')).toEqual([]);
  });
});
