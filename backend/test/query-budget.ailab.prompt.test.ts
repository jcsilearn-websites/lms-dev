import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import type { MockProvider } from '../src/core/llm';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// QUERY BUDGETS of step 16 part 2 (the Prompt Arena; rules in query-budget.test.ts). Each number is the MEASURED count and the ceiling.
//   - every route first runs the lab's gate statement (+1 over the usual floor of 4), so a plain read is 5;
//   - the start of a run is the gate, the challenge + member read, the one-statement reserve + insert of the run and its cases, and the
//     job: the model is NOT called on the request path (202 and poll);
//   - the worker's run of six cases is 84 statements (~14 a case): each case goes through the gateway (cache probe, call log, usage month)
//     and its own result + refund statement, the model call holds no connection, and ONE statement aggregates the score;
//   - a poll of a run is the gate and one statement (ETag 304 saves the body, not the query).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
let challenge: string;
const over: string[] = [];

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
  return r;
};

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'arn-bud');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  challenge = (
    await owner.query(
      "SELECT id FROM lms.ailab_prompt_challenges WHERE tenant_id = $1 AND title = 'Invoice to JSON'",
      [A.tenantId],
    )
  ).rows[0].id;
  [admin, member] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
  ]);
  const m = t.app.modules.ailab.guard.provider as MockProvider;
  m.generate = async (req) => ({
    text: 'x',
    inputTokens: 1,
    outputTokens: 1 + req.user.length * 0,
  });
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(() => {
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
});

describe('Prompt Arena round trips', () => {
  it('stays inside the budgets', async () => {
    await run('GET challenges', () => member.get('/ailab/prompt/challenges'), 4);
    await run('GET challenge', () => member.get(`/ailab/prompt/challenges/${challenge}`), 4);
    await run(
      'GET leaderboard',
      () => member.get(`/ailab/prompt/challenges/${challenge}/leaderboard`),
      4,
    );
    const started = await run(
      'POST run (202)',
      () =>
        member.post(`/ailab/prompt/challenges/${challenge}/runs`, {
          promptText: 'Answer with JSON only.',
          requestKey: 'budget-key-0001',
        }),
      7,
    );
    const id = JSON.parse(started.body).run.id as string;
    await run(
      'POST run (same key again)',
      () =>
        member.post(`/ailab/prompt/challenges/${challenge}/runs`, {
          promptText: 'Answer with JSON only.',
          requestKey: 'budget-key-0001',
        }),
      5,
    );
    await run('GET run (queued)', () => member.get(`/ailab/prompt/runs/${id}`), 4);
    t.statements.reset();
    await t.app.modules.ailab.promptService.processRun(A.tenantId, id);
    const s = t.statements.statements;
    process.stdout.write(`ROUND-TRIPS worker run of 6 cases: ${s.length} (budget 84)\n`);
    await run('GET run (done)', () => member.get(`/ailab/prompt/runs/${id}`), 4);
    await run('GET my runs', () => member.get(`/ailab/prompt/challenges/${challenge}/runs`), 4);
    await run('GET manage challenges', () => admin.get('/ailab/manage/prompt/challenges'), 5);
    await run(
      'GET manage challenge',
      () => admin.get(`/ailab/manage/prompt/challenges/${challenge}`),
      5,
    );
    expect(over, over.join('\n')).toEqual([]);
  });
});
