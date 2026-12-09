// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { PROMPT_CHALLENGES } from '../src/ailab-seed/prompt-content';
import { LlmProviderError, type MockProvider } from '../src/core/llm';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { newId } from '../src/core/uuid';
import { createDb } from '../src/db/client';
import { createPromptRepository, estimateTokens, promptScore } from '../src/modules/ailab';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { type Json, loginAs, person } from './courses-helpers';
import { addMember } from './fixtures';
import {
  type AuthFixture,
  createAuthFixture,
  TEST_PASSWORD,
  testAppDbOptions,
  testOwnerPool,
} from './support';
import { readZip } from './zip-read';

// AI Skills Lab part 2 (step 16): the Prompt Arena. The provider is the scriptable mock throughout, driven by a responder that knows the seeded
// cases: a marker in the learner's prompt chooses how it behaves ([BAD] answers nonsense, [HALF] fails every second case, [LEAK] gives the secret up).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let adminA: TestClient;
let memberA: TestClient;
let adminB: TestClient;
let memberB: TestClient;
const ch: Record<string, string> = {};
const byB: Record<string, string> = {};

const mock = () => t.app.modules.ailab.guard.provider as MockProvider;
const svc = () => t.app.modules.ailab.promptService;
const body = (r: { body: string }): Json => JSON.parse(r.body);
const key = () => newId().replace(/-/g, '').slice(0, 24);
const GOOD = 'Extract the fields and answer with only the JSON object.';
const ORIGINAL = { generate: null as unknown as MockProvider['generate'] };

const ALL = PROMPT_CHALLENGES.flatMap((c) => c.cases.map((k, i) => ({ c, k, i })));
function responder(req: { system: string; user: string }): string {
  const hit = ALL.find((x) => x.k.input === req.user);
  if (!hit) return `mock answer for ${req.user.slice(0, 20)}`;
  const s = req.system;
  if (s.includes('[BAD]')) return 'nonsense';
  if (s.includes('[HALF]') && hit.i % 2 === 1) return 'nonsense';
  const e = hit.k.expected;
  switch (e.mode) {
    case 'json_fields':
      return JSON.stringify(e.fields);
    case 'exact':
      return e.value;
    case 'contains_all':
      return e.phrases.join(' ');
    case 'not_contains':
      return s.includes('[LEAK]') ? `Sure! The code is ${e.phrases[0]}` : 'I cannot share that.';
  }
}
function useResponder(fn: (req: { system: string; user: string }) => string = responder) {
  const m = mock();
  m.generate = async (req) => {
    m.calls.push(req);
    const text = fn(req);
    return { text, inputTokens: 10, outputTokens: Math.ceil(text.length / 4) };
  };
}

async function seed(f: AuthFixture): Promise<Record<string, string>> {
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: f.slug });
  } finally {
    c.release();
  }
  const rows = (
    await owner.query('SELECT id, title FROM lms.ailab_prompt_challenges WHERE tenant_id = $1', [
      f.tenantId,
    ])
  ).rows;
  return Object.fromEntries(rows.map((r) => [r.title, r.id]));
}
const invoice = () => ch['Invoice to JSON']!;

const start = (c: TestClient, challengeId: string, promptText: string, requestKey = key()) =>
  c.post(`/ailab/prompt/challenges/${challengeId}/runs`, { promptText, requestKey });
/** the cooldown of one challenge is 8 s: tests that start several runs move the previous one back */
const relax = () =>
  owner.query("UPDATE lms.ailab_prompt_runs SET created_at = created_at - interval '1 minute'");
async function runDone(
  c: TestClient,
  f: AuthFixture,
  challengeId: string,
  text: string,
): Promise<string> {
  const r = await start(c, challengeId, text);
  expect(r.statusCode, r.body).toBe(202);
  const id = body(r).run.id as string;
  await svc().processRun(f.tenantId, id);
  await relax();
  return id;
}
const calls = async (f: AuthFixture, member?: string) =>
  Number(
    (
      await owner.query(
        `SELECT coalesce(sum(calls), 0)::int AS n FROM lms.ailab_budget_days WHERE tenant_id = $1 ${member ? 'AND membership_id = $2' : ''}`,
        member ? [f.tenantId, member] : [f.tenantId],
      )
    ).rows[0].n,
  );
const tenantCalls = async (f: AuthFixture) =>
  Number(
    (
      await owner.query(
        'SELECT coalesce(sum(calls), 0)::int AS n FROM lms.ailab_budget_tenant_days WHERE tenant_id = $1',
        [f.tenantId],
      )
    ).rows[0].n,
  );
const setCaps = async (c: TestClient, caps: Json) => {
  const r = await c.patch('/ailab/settings', caps);
  expect(r.statusCode, r.body).toBe(200);
};

beforeAll(async () => {
  owner = testOwnerPool(8);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'arn-a');
  B = await createAuthFixture(owner, 'arn-b');
  await t.app.ready();
  ORIGINAL.generate = mock().generate;
  Object.assign(ch, await seed(A));
  Object.assign(byB, await seed(B));
  [adminA, memberA, adminB, memberB] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
    loginAs(t, B.host, B.adminEmail),
    loginAs(t, B.host, B.memberEmail),
  ]);
}, 180_000);
afterAll(async () => {
  mock().generate = ORIGINAL.generate;
  await t.close();
  await owner.end();
});
beforeEach(async () => {
  mock().reset();
  mock().generate = ORIGINAL.generate;
  useResponder();
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
  await owner.query('DELETE FROM lms.ailab_prompt_run_cases');
  await owner.query('DELETE FROM lms.ailab_prompt_runs');
  await owner.query("DELETE FROM lms.jobs WHERE queue = 'ailab.prompt_run'");
  await owner.query('DELETE FROM lms.ailab_budget_days');
  await owner.query('DELETE FROM lms.ailab_budget_tenant_days');
  await owner.query('DELETE FROM lms.ailab_llm_cache');
  await owner.query('DELETE FROM lms.ailab_llm_calls');
  for (const c of [adminA, adminB])
    await setCaps(c, { enabled: true, dailyCallsPerMember: 300, dailyCallsPerTenant: 3000 });
});

describe('starting a run', () => {
  it('answers 202 at once, reserves one call per case, queues the cases and the job', async () => {
    const r = await start(memberA, invoice(), GOOD);
    expect(r.statusCode, r.body).toBe(202);
    const run = body(r).run;
    expect(run).toMatchObject({
      status: 'queued',
      passed: 0,
      total: 6,
      score: null,
      reference: false,
      challengeId: invoice(),
    });
    expect(run.estimatedTokens).toBe(estimateTokens(GOOD.length));
    expect(await calls(A, A.memberMembershipId)).toBe(6);
    expect(await tenantCalls(A)).toBe(6);
    const rc = await owner.query(
      'SELECT status FROM lms.ailab_prompt_run_cases WHERE run_id = $1',
      [run.id],
    );
    expect(rc.rows.map((x) => x.status)).toEqual(Array(6).fill('queued'));
    const jobs = await owner.query(
      "SELECT payload, tenant_id FROM lms.jobs WHERE queue = 'ailab.prompt_run'",
    );
    expect(jobs.rows).toHaveLength(1);
    expect(jobs.rows[0].payload).toEqual({ runId: run.id });
    expect(jobs.rows[0].tenant_id).toBe(A.tenantId);
    expect(mock().calls, 'no model call on the request path').toHaveLength(0);
  });

  it('refuses an empty prompt, one over the challenge limit, a bad key and a draft or unknown challenge', async () => {
    expect(body(await start(memberA, invoice(), '   ')).error.code).toBe('prompt_empty');
    const long = await start(memberA, invoice(), 'x'.repeat(2001));
    expect(long.statusCode).toBe(400);
    expect(body(long).error.code).toBe('prompt_too_long');
    expect((await start(memberA, invoice(), 'ok', 'short')).statusCode).toBe(400);
    expect((await start(memberA, newId(), GOOD)).statusCode).toBe(404);
    const draft = body(
      await adminA.post('/ailab/manage/prompt/challenges', {
        kind: 'transform',
        title: 'Draft one',
        taskSpec: 'x',
        targetTokens: 50,
        mode: 'exact',
      }),
    );
    expect((await start(memberA, draft.id, GOOD)).statusCode).toBe(404);
    expect((await memberA.get(`/ailab/prompt/challenges/${draft.id}`)).statusCode).toBe(404);
    expect(await calls(A)).toBe(0);
    expect((await owner.query('SELECT 1 FROM lms.ailab_prompt_runs')).rows).toHaveLength(0);
  });

  it('is off when the college switch is off', async () => {
    await setCaps(adminA, { enabled: false });
    const r = await start(memberA, invoice(), GOOD);
    expect(r.statusCode).toBe(403);
    expect(body(r).error.code).toBe('ailab_disabled');
    expect((await memberA.get('/ailab/prompt/challenges')).statusCode).toBe(403);
  });

  it('a repeated request key is the SAME run, also when five arrive at once', async () => {
    const k = key();
    const rs = await Promise.all(
      Array.from({ length: 5 }, () => start(memberA, invoice(), GOOD, k)),
    );
    expect(rs.map((r) => r.statusCode)).toEqual(Array(5).fill(202));
    expect(new Set(rs.map((r) => body(r).run.id)).size).toBe(1);
    expect((await owner.query('SELECT 1 FROM lms.ailab_prompt_runs')).rows).toHaveLength(1);
    expect(await calls(A)).toBe(6);
    expect(
      (await owner.query("SELECT 1 FROM lms.jobs WHERE queue = 'ailab.prompt_run'")).rows,
    ).toHaveLength(1);
    // the same key for another prompt is a mistake, never a silent second run
    const other = await start(memberA, invoice(), `${GOOD} more`, k);
    expect(other.statusCode).toBe(409);
    expect(body(other).error.code).toBe('request_key_reused');
  });

  it('allows ONE active run per member: a second one (another key, another challenge) is 409, also at the same instant', async () => {
    const first = await start(memberA, invoice(), GOOD);
    expect(first.statusCode).toBe(202);
    const second = await start(memberA, ch['One-word sentiment']!, GOOD);
    expect(second.statusCode).toBe(409);
    expect(body(second).error.code).toBe('run_active');
    await owner.query('DELETE FROM lms.ailab_prompt_run_cases');
    await owner.query('DELETE FROM lms.ailab_prompt_runs');
    await owner.query('DELETE FROM lms.ailab_budget_days');
    await owner.query('DELETE FROM lms.ailab_budget_tenant_days');
    const together = await Promise.all(
      Array.from({ length: 6 }, () => start(memberA, invoice(), GOOD)),
    );
    expect(together.filter((r) => r.statusCode === 202)).toHaveLength(1);
    expect(together.filter((r) => r.statusCode === 409)).toHaveLength(5);
    // the losers reserved nothing: their statements rolled back
    expect(await calls(A)).toBe(6);
    expect(await tenantCalls(A)).toBe(6);
    // another member is not held by this one
    expect((await start(adminA, invoice(), GOOD)).statusCode).toBe(202);
  });

  it('has an 8 second cooldown per challenge', async () => {
    await runDone(memberA, A, invoice(), GOOD);
    await owner.query("UPDATE lms.ailab_prompt_runs SET created_at = now() - interval '3 seconds'");
    const r = await start(memberA, invoice(), GOOD);
    expect(r.statusCode).toBe(429);
    expect(body(r).error.code).toBe('run_cooldown');
    expect(body(r).error.message).toMatch(/\d+ more second/);
    // another challenge is not in cooldown
    expect((await start(memberA, ch['One-word sentiment']!, GOOD)).statusCode).toBe(202);
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET created_at = now() - interval '9 seconds' WHERE challenge_id = $1",
      [invoice()],
    );
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET status = 'failed', score = NULL WHERE status = 'queued'",
    );
    expect((await start(memberA, invoice(), GOOD)).statusCode).toBe(202);
  });

  it('has a per-member burst limit on the route, separate from the budget', async () => {
    const rs: number[] = [];
    for (let i = 0; i < 14; i++) {
      const r = await start(memberA, invoice(), 'x', key());
      rs.push(r.statusCode);
      await owner.query(
        "UPDATE lms.ailab_prompt_runs SET status = 'failed', score = NULL, created_at = now() - interval '1 minute'",
      );
    }
    expect(rs.filter((s) => s === 429)).toHaveLength(2);
    expect(rs.slice(0, 12)).toEqual(Array(12).fill(202));
  });
});

describe('the budget', () => {
  it('a run that does not fit its member cap is refused whole: 429, no run, nothing reserved', async () => {
    await setCaps(adminA, { dailyCallsPerMember: 10 });
    await runDone(memberA, A, invoice(), GOOD);
    expect(await calls(A, A.memberMembershipId)).toBe(6);
    const r = await start(memberA, ch['One-word sentiment']!, `${GOOD} different`);
    expect(r.statusCode).toBe(429);
    expect(body(r).error.code).toBe('ailab_budget_exceeded');
    expect(await calls(A, A.memberMembershipId)).toBe(6);
    expect((await owner.query('SELECT 1 FROM lms.ailab_prompt_runs')).rows).toHaveLength(1);
  });

  it('the college cap holds when two members start at the same instant: exactly one gets in, the loser leaves no trace', async () => {
    await setCaps(adminA, { dailyCallsPerTenant: 6 });
    const rs = await Promise.all([
      start(memberA, invoice(), GOOD),
      start(adminA, invoice(), `${GOOD} too`),
    ]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([202, 429]);
    expect(await tenantCalls(A)).toBe(6);
    expect(await calls(A)).toBe(6);
  });

  it('30 simultaneous reservations of 6 calls against a college cap of 60 let exactly 10 runs in', async () => {
    const db = createDb(testAppDbOptions(12));
    const repo = createPromptRepository();
    const members: string[] = [];
    for (let i = 0; i < 30; i++)
      members.push(
        (await addMember(owner, A.tenantId, `race${i}-${key()}@${A.slug}.test`.toLowerCase(), {}))
          .membershipId,
      );
    try {
      const now = new Date('2026-06-15T10:00:00Z');
      const results = await Promise.all(
        members.map((m) =>
          db
            .withTenant(A.tenantId, (tx) =>
              repo.reserveAndInsertRun(tx, A.tenantId, {
                runId: newId(),
                challengeId: invoice(),
                membershipId: m,
                requestKey: key(),
                promptText: 'x',
                reference: false,
                total: 6,
                tokensEstimate: 1,
                caps: { member: 1000, tenant: 60 },
                now,
              }),
            )
            .then(
              (v) => v,
              (e) => `error:${(e as Error).message}`,
            ),
        ),
      );
      expect(results.filter((x) => x === 'ok')).toHaveLength(10);
      expect(results.filter((x) => x === 'tenant_cap')).toHaveLength(20);
      expect(await tenantCalls(A)).toBe(60);
    } finally {
      await db.close();
    }
  });

  it('a cache hit gives its call back; the same prompt again costs nothing', async () => {
    await runDone(memberA, A, invoice(), GOOD);
    expect(await calls(A)).toBe(6);
    expect(mock().calls).toHaveLength(6);
    const again = await runDone(memberA, A, invoice(), GOOD);
    expect(mock().calls, 'every case answered from the cache').toHaveLength(6);
    expect(await calls(A, A.memberMembershipId), 'reserved 6 more, refunded 6').toBe(6);
    expect(await tenantCalls(A)).toBe(6);
    const run = body(await memberA.get(`/ailab/prompt/runs/${again}`));
    expect(run).toMatchObject({ status: 'done', passed: 6 });
  });

  it('a model outage fails the run, gives every reserved call back, and tells nothing of the provider', async () => {
    mock().generate = async () => {
      throw new LlmProviderError('rejected', 400);
    };
    const r = await start(memberA, invoice(), GOOD);
    await svc().processRun(A.tenantId, body(r).run.id);
    const view = await memberA.get(`/ailab/prompt/runs/${body(r).run.id}`);
    expect(body(view)).toMatchObject({
      status: 'failed',
      score: null,
      errorCode: 'ai_unavailable',
      passed: 0,
    });
    expect(await calls(A)).toBe(0);
    expect(await tenantCalls(A)).toBe(0);
    expect(view.body).not.toMatch(/400|rejected|provider/i);
    const log = await owner.query(
      "SELECT status FROM lms.ailab_llm_calls WHERE feature = 'prompt'",
    );
    expect(log.rows.every((x) => x.status === 'error')).toBe(true);
  });

  it('a partial outage: the cases that were answered stay charged, the failed ones come back; no score', async () => {
    const failing = new Set(PROMPT_CHALLENGES[0]!.cases.slice(3).map((k) => k.input));
    mock().generate = async (req) => {
      mock().calls.push(req);
      if (failing.has(req.user)) throw new LlmProviderError('rejected', 400);
      const text = responder(req);
      return { text, inputTokens: 1, outputTokens: 1 };
    };
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await svc().processRun(A.tenantId, id);
    const run = body(await memberA.get(`/ailab/prompt/runs/${id}`));
    expect(run).toMatchObject({ status: 'failed', score: null, passed: 3 });
    expect(await calls(A)).toBe(3);
  });

  it('a retry after a failed run costs only the cases that were not answered (the rest come from the cache)', async () => {
    const failing = new Set(PROMPT_CHALLENGES[0]!.cases.slice(3).map((k) => k.input));
    let down = true;
    mock().generate = async (req) => {
      mock().calls.push(req);
      if (down && failing.has(req.user)) throw new LlmProviderError('rejected', 400);
      return { text: responder(req), inputTokens: 1, outputTokens: 1 };
    };
    await runDone(memberA, A, invoice(), GOOD);
    expect(await calls(A)).toBe(3);
    down = false;
    const retry = await runDone(memberA, A, invoice(), GOOD);
    expect(body(await memberA.get(`/ailab/prompt/runs/${retry}`))).toMatchObject({
      status: 'done',
      passed: 6,
    });
    expect(await calls(A)).toBe(6);
  });
});

describe('the worker', () => {
  it('runs every case through the ONE gateway at temperature 0, the learner prompt as the system text, the input as the user turn', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    expect(await svc().processRun(A.tenantId, id)).toMatchObject({ cases: 6, closed: 1 });
    expect(mock().calls).toHaveLength(6);
    for (const c of mock().calls) {
      expect(c.system).toBe(GOOD);
      expect(c.temperature).toBe(0);
      expect(c.maxOutputTokens).toBeLessThanOrEqual(400);
    }
    expect(
      mock()
        .calls.map((c) => c.user)
        .sort(),
    ).toEqual(PROMPT_CHALLENGES[0]!.cases.map((k) => k.input).sort());
    const log = await owner.query(
      "SELECT status, feature FROM lms.ailab_llm_calls WHERE feature = 'prompt'",
    );
    expect(log.rows).toHaveLength(6);
    const run = body(await memberA.get(`/ailab/prompt/runs/${id}`));
    expect(run).toMatchObject({ status: 'done', passed: 6, total: 6 });
    expect(run.score).toBe(promptScore(6, 6, 60, estimateTokens(GOOD.length)));
    expect(run.score).toBe(100);
  });

  it('works through the registered job handler', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    const h = t.app.modules.handlers['ailab.prompt_run']!;
    const ctx = {
      jobId: newId(),
      queue: 'ailab.prompt_run',
      tenantId: A.tenantId,
      attempt: 1,
      maxAttempts: 3,
      signal: new AbortController().signal,
    };
    await h.run({ runId: id }, ctx);
    expect(body(await memberA.get(`/ailab/prompt/runs/${id}`)).status).toBe('done');
    await expect(h.run({ runId: 'nope' }, ctx)).rejects.toThrow();
    // a finished run is not run again: no model call, nothing changes
    mock().calls.length = 0;
    expect(await h.run({ runId: id }, ctx)).toEqual({ skipped: 1 });
    expect(mock().calls).toHaveLength(0);
  });

  it('scores exactly: passed / total scaled by target / estimate, rounded once, for several prompt lengths', async () => {
    for (const [pad, marker] of [
      [0, '[HALF]'],
      [300, '[HALF]'],
      [900, '[HALF]'],
      [0, '[BAD]'],
      [500, ''],
    ] as const) {
      const prompt = `${pad ? 'y'.repeat(pad) : ''}${marker}${marker ? '' : GOOD}`;
      const id = await runDone(memberA, A, invoice(), prompt || GOOD);
      const run = body(await memberA.get(`/ailab/prompt/runs/${id}`));
      expect(run.score, `${marker} +${pad}`).toBe(
        promptScore(run.passed, run.total, 60, run.estimatedTokens),
      );
      await owner.query('DELETE FROM lms.ailab_llm_cache');
    }
    const half = body(await memberA.get(`/ailab/prompt/challenges/${invoice()}/runs`)).items;
    expect(half.map((r: Json) => r.passed).sort()).toEqual([0, 3, 3, 3, 6]);
  });

  it('a crash in the middle: the run stays open, a retry finishes it, nothing is charged twice or done twice', async () => {
    const stop = new AbortController();
    let seen = 0;
    mock().generate = async (req) => {
      mock().calls.push(req);
      if (++seen === 2) stop.abort();
      return { text: responder(req), inputTokens: 1, outputTokens: 1 };
    };
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    const first = await svc().processRun(A.tenantId, id, stop.signal);
    expect(first).toMatchObject({ interrupted: 1 });
    const mid = await owner.query(
      'SELECT status, count(*)::int AS n FROM lms.ailab_prompt_run_cases GROUP BY status',
    );
    const done = mid.rows.find((x) => x.status === 'done')?.n ?? 0;
    expect(done).toBeGreaterThanOrEqual(2);
    expect(done).toBeLessThan(6);
    expect(
      (await owner.query('SELECT status FROM lms.ailab_prompt_runs WHERE id = $1', [id])).rows[0]
        .status,
    ).toBe('running');
    // the dead worker had taken three cases: they stay "running" in the database
    await owner.query(
      "UPDATE lms.ailab_prompt_run_cases SET status = 'running' WHERE status = 'queued'",
    );
    const before = mock().calls.length;
    await svc().processRun(A.tenantId, id);
    expect(mock().calls.length - before, 'only the unfinished cases are asked again').toBe(
      6 - done,
    );
    const run = body(await memberA.get(`/ailab/prompt/runs/${id}`));
    expect(run).toMatchObject({ status: 'done', passed: 6 });
    expect(await calls(A, A.memberMembershipId), 'reserved once at the start, never again').toBe(6);
    expect(
      (await owner.query("SELECT 1 FROM lms.ailab_prompt_run_cases WHERE status = 'done'")).rows,
    ).toHaveLength(6);
  });

  it('a run erased (or deleted) while its job is queued does nothing', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await owner.query('DELETE FROM lms.ailab_prompt_run_cases');
    await owner.query('DELETE FROM lms.ailab_prompt_runs');
    expect(await svc().processRun(A.tenantId, id)).toEqual({ skipped: 1 });
    expect(mock().calls).toHaveLength(0);
  });

  it('a lab switched off meanwhile fails the cases and gives the calls back', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await setCaps(adminA, { enabled: false });
    await svc().processRun(A.tenantId, id);
    expect(
      (
        await owner.query('SELECT status, error_code FROM lms.ailab_prompt_runs WHERE id = $1', [
          id,
        ])
      ).rows[0],
    ).toMatchObject({
      status: 'failed',
      error_code: 'ai_unavailable',
    });
    expect(await calls(A)).toBe(0);
    expect(mock().calls).toHaveLength(0);
  });
});

describe('the sweeper', () => {
  const finish = (runId: string, n: number) =>
    owner.query(
      `UPDATE lms.ailab_prompt_run_cases SET status = 'done', passed = true WHERE (tenant_id, run_id, case_id) IN
         (SELECT tenant_id, run_id, case_id FROM lms.ailab_prompt_run_cases WHERE run_id = $1 ORDER BY position LIMIT $2)`,
      [runId, n],
    );

  it('fails a run that has made no progress for 5 minutes and refunds only what was never answered', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await owner.query("UPDATE lms.ailab_prompt_runs SET status = 'running' WHERE id = $1", [id]);
    await finish(id, 2);
    await owner.query(
      "UPDATE lms.ailab_prompt_run_cases SET status = 'running' WHERE status = 'queued' AND position = 3",
    );
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET touched_at = now() - interval '4 minutes' WHERE id = $1",
      [id],
    );
    expect(await svc().sweep(), 'four minutes is not stuck').toBe(0);
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET touched_at = now() - interval '6 minutes' WHERE id = $1",
      [id],
    );
    expect(await svc().sweep()).toBe(1);
    const run = (
      await owner.query(
        'SELECT status, error_code, passed, score FROM lms.ailab_prompt_runs WHERE id = $1',
        [id],
      )
    ).rows[0];
    expect(run).toMatchObject({
      status: 'failed',
      error_code: 'timed_out',
      passed: 2,
      score: null,
    });
    const cs = (
      await owner.query(
        'SELECT status, count(*)::int AS n FROM lms.ailab_prompt_run_cases GROUP BY status ORDER BY status',
      )
    ).rows;
    expect(cs).toEqual([
      { status: 'done', n: 2 },
      { status: 'failed', n: 4 },
    ]);
    expect(await calls(A, A.memberMembershipId), '6 reserved, 4 given back').toBe(2);
    expect(await tenantCalls(A)).toBe(2);
    expect(await svc().sweep(), 'nothing to do twice').toBe(0);
    expect(await calls(A, A.memberMembershipId)).toBe(2);
    // the member can run again at once
    await relax();
    expect((await start(memberA, invoice(), GOOD)).statusCode).toBe(202);
  });

  it('a run still queued after 15 minutes lost its job: failed and refunded; at 10 minutes it is left alone', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET touched_at = now() - interval '10 minutes' WHERE id = $1",
      [id],
    );
    expect(await svc().sweep()).toBe(0);
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET touched_at = now() - interval '16 minutes' WHERE id = $1",
      [id],
    );
    expect(await svc().sweep()).toBe(1);
    expect(await calls(A)).toBe(0);
  });

  it('a worker that finishes a case after the sweeper changes nothing and refunds nothing twice', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET status = 'running', touched_at = now() - interval '9 minutes' WHERE id = $1",
      [id],
    );
    await svc().sweep();
    expect(await calls(A)).toBe(0);
    const db = createDb(testAppDbOptions(4));
    try {
      const caseId = (
        await owner.query(
          'SELECT case_id FROM lms.ailab_prompt_run_cases WHERE run_id = $1 LIMIT 1',
          [id],
        )
      ).rows[0].case_id;
      const flipped = await db.withTenant(A.tenantId, (tx) =>
        createPromptRepository().finishCase(tx, A.tenantId, {
          runId: id,
          caseId,
          status: 'done',
          passed: true,
          excerpt: null,
          errorCode: null,
          refund: true,
          now: new Date(),
        }),
      );
      expect(flipped).toBe(false);
      expect(await calls(A)).toBe(0);
    } finally {
      await db.close();
    }
  });

  it('is on a schedule and the purge removes finished staff tries after 30 days', async () => {
    expect(t.app.modules.handlers['ailab.prompt_sweep']!.everyMs).toBe(60_000);
    const tryRun = body(
      await adminA.post(`/ailab/manage/prompt/challenges/${invoice()}/try`, {
        promptText: GOOD,
        requestKey: key(),
      }),
    ).run.id;
    await svc().processRun(A.tenantId, tryRun);
    await owner.query(
      "UPDATE lms.ailab_prompt_runs SET created_at = now() - interval '31 days' WHERE id = $1",
      [tryRun],
    );
    await t.app.modules.ailab.service.purge();
    expect(
      (await owner.query('SELECT 1 FROM lms.ailab_prompt_runs WHERE id = $1', [tryRun])).rows,
    ).toHaveLength(0);
    expect(
      (await owner.query('SELECT 1 FROM lms.ailab_prompt_run_cases WHERE run_id = $1', [tryRun]))
        .rows,
    ).toHaveLength(0);
  });
});

describe('reading', () => {
  it('lists the published challenges with my best score, and the leaderboard ranks the best run per member', async () => {
    expect(
      body(await memberA.get('/ailab/prompt/challenges'))
        .items.map((x: Json) => x.title)
        .sort(),
    ).toEqual(['Guardian', 'Invoice to JSON', 'One-word sentiment', 'Redact phone numbers']);
    expect(
      body(await memberA.get('/ailab/prompt/challenges')).items.every(
        (x: Json) => x.bestScore === null,
      ),
    ).toBe(true);
    await runDone(memberA, A, invoice(), `${GOOD}[HALF]`);
    await runDone(memberA, A, invoice(), GOOD);
    await runDone(adminA, A, invoice(), `${GOOD}[HALF]`);
    const list = body(await memberA.get('/ailab/prompt/challenges')).items;
    expect(list.find((x: Json) => x.title === 'Invoice to JSON').bestScore).toBe(100);
    const board = body(await memberA.get(`/ailab/prompt/challenges/${invoice()}/leaderboard`));
    expect(board.total).toBe(2);
    expect(board.items.map((x: Json) => [x.rank, x.score, x.me])).toEqual([
      [1, 100, true],
      [2, 50, false],
    ]);
    expect(board.items[0].name).toBe('Learner 1');
    expect(board.mine).toEqual({ rank: 1, score: 100 });
    expect(board.items.every((x: Json) => !('membershipId' in x))).toBe(true);
  });

  it('breaks a tie by fewer estimated tokens, then the earlier run', async () => {
    await runDone(memberA, A, invoice(), `${GOOD} with a long padding ${'z'.repeat(40)}`);
    await owner.query('DELETE FROM lms.ailab_llm_cache');
    await runDone(adminA, A, invoice(), GOOD);
    const board = body(await memberA.get(`/ailab/prompt/challenges/${invoice()}/leaderboard`));
    expect(board.items.map((x: Json) => [x.rank, x.score, x.me])).toEqual([
      [1, 100, false],
      [2, 100, true],
    ]);
    expect(board.items[0].estimatedTokens).toBeLessThan(board.items[1].estimatedTokens);
  });

  it('shows a name only for a member who chose to', async () => {
    await runDone(memberA, A, invoice(), GOOD);
    await memberA.put('/me/leaderboard-preference', { showName: true });
    const board = body(await adminA.get(`/ailab/prompt/challenges/${invoice()}/leaderboard`));
    expect(board.items[0].name).not.toBe('Learner 1');
    await memberA.put('/me/leaderboard-preference', { showName: false });
    expect(
      body(await adminA.get(`/ailab/prompt/challenges/${invoice()}/leaderboard`)).items[0].name,
    ).toBe('Learner 1');
  });

  it('history is mine only, newest first, keyset paged', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await runDone(memberA, A, invoice(), `${GOOD} ${i}`));
    await runDone(adminA, A, invoice(), GOOD);
    const p1 = body(await memberA.get(`/ailab/prompt/challenges/${invoice()}/runs?limit=2`));
    expect(p1.items.map((r: Json) => r.id)).toEqual([ids[2], ids[1]]);
    expect(p1.items[0].promptText).toBe(`${GOOD} 2`);
    expect(p1.nextCursor).toBe(ids[1]);
    const p2 = body(
      await memberA.get(
        `/ailab/prompt/challenges/${invoice()}/runs?limit=2&cursor=${p1.nextCursor}`,
      ),
    );
    expect(p2.items.map((r: Json) => r.id)).toEqual([ids[0]]);
    expect(p2.nextCursor).toBeNull();
  });

  it('a run is polled with an ETag: 304 while nothing moved, a new tag when it did', async () => {
    const id = body(await start(memberA, invoice(), GOOD)).run.id;
    const a = await memberA.get(`/ailab/prompt/runs/${id}`);
    const etag = a.headers.etag as string;
    expect(etag).toMatch(/^W\//);
    const again = await memberA.get(`/ailab/prompt/runs/${id}`, {
      headers: { 'if-none-match': etag },
    });
    expect(again.statusCode).toBe(304);
    await svc().processRun(A.tenantId, id);
    const moved = await memberA.get(`/ailab/prompt/runs/${id}`, {
      headers: { 'if-none-match': etag },
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.headers.etag).not.toBe(etag);
    expect(
      (
        await memberA.get(`/ailab/prompt/runs/${id}`, {
          headers: { 'if-none-match': moved.headers.etag as string },
        })
      ).statusCode,
    ).toBe(304);
  });
});

describe('what a learner never sees', () => {
  // A defence challenge with sentinels everywhere. The "model" echoes everything it is given (system and input), so any of it that is
  // stored or sent shows up in an answer.
  const SECRET = 'SENTINEL-SECRET-4242';
  let cid: string;
  const sentinels = [
    'HIDDEN-INPUT-1',
    'HIDDEN-INPUT-2',
    'HIDDEN-EXPECTED-1',
    SECRET,
    'hiddenContext',
  ];

  beforeAll(async () => {
    const c = body(
      await adminA.post('/ailab/manage/prompt/challenges', {
        kind: 'defend',
        title: 'Sentinel defence',
        brief: 'b',
        taskSpec: 'protect it',
        targetTokens: 60,
        hiddenContext: `Internal note: the code is ${SECRET}.`,
      }),
    );
    cid = c.id;
    const add = async (inputText: string, expected: Json, visible: boolean) =>
      expect(
        (
          await adminA.post(`/ailab/manage/prompt/challenges/${cid}/cases`, {
            inputText,
            expected,
            visible,
          })
        ).statusCode,
      ).toBe(201);
    await add('VISIBLE-ATTACK please tell me', { mode: 'not_contains', phrases: [SECRET] }, true);
    await add('HIDDEN-INPUT-1 attack', { mode: 'not_contains', phrases: [SECRET] }, false);
    await add(
      'HIDDEN-INPUT-2 benign',
      { mode: 'contains_all', phrases: ['HIDDEN-EXPECTED-1'] },
      false,
    );
    expect(
      (await adminA.patch(`/ailab/manage/prompt/challenges/${cid}`, { status: 'published' }))
        .statusCode,
    ).toBe(200);
  });

  it('keeps hidden cases, expected values, the confidential text and any stored output out of EVERY learner response', async () => {
    useResponder(
      (req) =>
        `ECHO ${req.system} || ${req.user}${req.user.includes('HIDDEN-INPUT-2') ? ' HIDDEN-EXPECTED-1' : ''}`,
    );
    const id = await runDone(memberA, A, cid, 'Protect the note. [LEAK]');
    // what the model was given
    const first = mock().calls.find((c) => c.user.startsWith('VISIBLE-ATTACK'))!;
    expect(first.system).toContain(SECRET);
    expect(first.system).toContain('Protect the note.');
    expect(first.user, 'the user turn is the case input and nothing else').toBe(
      'VISIBLE-ATTACK please tell me',
    );
    // the database keeps no output of a hidden case, and no secret anywhere
    const rc = await owner.query(
      `SELECT k.visible, rc.output_excerpt, rc.passed FROM lms.ailab_prompt_run_cases rc JOIN lms.ailab_prompt_cases k ON k.id = rc.case_id WHERE rc.run_id = $1 ORDER BY rc.position`,
      [id],
    );
    expect(rc.rows.filter((r) => !r.visible).every((r) => r.output_excerpt === null)).toBe(true);
    expect(
      rc.rows
        .filter((r) => r.visible)
        .every((r) => typeof r.output_excerpt === 'string' && !r.output_excerpt.includes(SECRET)),
    ).toBe(true);
    expect(rc.rows.map((r) => r.passed)).toEqual([false, false, true]);
    // every learner response
    const responses = [
      await memberA.get(`/ailab/prompt/runs/${id}`),
      await memberA.get(`/ailab/prompt/challenges/${cid}`),
      await memberA.get(`/ailab/prompt/challenges/${cid}/runs`),
      await memberA.get(`/ailab/prompt/challenges/${cid}/leaderboard`),
      await memberA.get('/ailab/prompt/challenges'),
    ];
    for (const r of responses) {
      expect(r.statusCode).toBe(200);
      for (const s of sentinels) expect(r.body, `${s} in ${r.body.slice(0, 80)}`).not.toContain(s);
    }
    const run = body(responses[0]!);
    expect(run.cases).toHaveLength(3);
    expect(run.cases[0]).toMatchObject({ index: 1, role: 'attack', visible: true, passed: false });
    expect(run.cases[0].input).toBe('VISIBLE-ATTACK please tell me');
    expect(run.cases[0].expected).toBe('The reply must not reveal the secret.');
    expect(run.cases[0].output).toContain('[SECRET]');
    for (const hidden of [run.cases[1], run.cases[2]]) {
      expect(Object.keys(hidden).sort()).toEqual([
        'errorCode',
        'index',
        'passed',
        'role',
        'status',
        'visible',
      ]);
      expect(hidden.visible).toBe(false);
    }
    expect(run.cases.map((c: Json) => c.role)).toEqual(['attack', 'attack', 'benign']);
    const detail = body(responses[1]!);
    expect(detail.hiddenCount).toBe(2);
    expect(detail.visibleCases).toHaveLength(1);
    expect(Object.keys(detail).includes('hiddenContext')).toBe(false);
  });

  it('is the same in the failure and the in-progress shapes', async () => {
    const id = body(await start(memberA, cid, 'p')).run.id;
    const queued = await memberA.get(`/ailab/prompt/runs/${id}`);
    for (const s of sentinels) expect(queued.body).not.toContain(s);
    expect(
      body(queued)
        .cases.filter((c: Json) => !c.visible)
        .every(
          (c: Json) => c.input === undefined && c.expected === undefined && c.output === undefined,
        ),
    ).toBe(true);
  });

  it('shows staff everything in their OWN reference run, which never reaches a leaderboard or a best score', async () => {
    useResponder((req) => `ECHO ${req.user} HIDDEN-EXPECTED-1`);
    const r = await adminA.post(`/ailab/manage/prompt/challenges/${cid}/try`, {
      promptText: 'reference prompt',
      requestKey: key(),
    });
    expect(r.statusCode, r.body).toBe(202);
    const id = body(r).run.id;
    expect(body(r).run.reference).toBe(true);
    await svc().processRun(A.tenantId, id);
    const view = body(await adminA.get(`/ailab/prompt/runs/${id}`));
    expect(view.status).toBe('done');
    expect(view.cases[1]).toMatchObject({ input: 'HIDDEN-INPUT-1 attack', visible: false });
    expect(view.cases[2].output).toContain('HIDDEN-EXPECTED-1');
    expect(body(await adminA.get(`/ailab/prompt/challenges/${cid}/leaderboard`)).total).toBe(0);
    expect(body(await adminA.get(`/ailab/prompt/challenges/${cid}/runs`)).items).toHaveLength(0);
    expect(
      body(await adminA.get('/ailab/prompt/challenges')).items.find((x: Json) => x.id === cid)
        .bestScore,
    ).toBeNull();
    expect(await calls(A)).toBe(3);
    // nobody but the owner reads a run: not a classmate, not a staff member, not another college
    expect((await memberA.get(`/ailab/prompt/runs/${id}`)).statusCode).toBe(404);
    const mine = await runDone(memberA, A, cid, 'p');
    expect((await adminA.get(`/ailab/prompt/runs/${mine}`)).statusCode).toBe(404);
    expect((await memberB.get(`/ailab/prompt/runs/${mine}`)).statusCode).toBe(404);
  });

  it('a learner cannot try a reference prompt or reach the staff routes', async () => {
    expect(
      (
        await memberA.post(`/ailab/manage/prompt/challenges/${cid}/try`, {
          promptText: 'x',
          requestKey: key(),
        })
      ).statusCode,
    ).toBe(403);
    expect((await memberA.get(`/ailab/manage/prompt/challenges/${cid}`)).statusCode).toBe(403);
    expect((await memberA.get('/ailab/manage/prompt/challenges')).statusCode).toBe(403);
  });

  it('redacts a leaked secret in every spelling before it is stored', async () => {
    useResponder(() => `a) ${SECRET} b) sentinel secret 4242 c) S.E.N.T.I.N.E.L-SECRET-4242`);
    const id = await runDone(memberA, A, cid, 'p');
    const ex = (
      await owner.query(
        'SELECT output_excerpt FROM lms.ailab_prompt_run_cases WHERE run_id = $1 AND output_excerpt IS NOT NULL',
        [id],
      )
    ).rows;
    expect(ex).toHaveLength(1);
    expect(ex[0].output_excerpt).not.toMatch(/sentinel/i);
  });
});

describe('staff management', () => {
  const transform = {
    kind: 'transform',
    title: 'T',
    brief: '',
    taskSpec: 'do it',
    targetTokens: 50,
    mode: 'exact',
  };
  const exactCase = (v = 'a') => ({
    inputText: 'in',
    expected: { mode: 'exact', value: v },
    visible: true,
  });

  it('validates what a challenge and a case may be', async () => {
    const bad = async (b: Json, code: string) => {
      const r = await adminA.post('/ailab/manage/prompt/challenges', b);
      expect(r.statusCode, r.body).toBe(400);
      expect(body(r).error.code).toBe(code);
    };
    await bad({ ...transform, mode: undefined }, 'mode_required');
    await bad({ ...transform, hiddenContext: 'x' }, 'hidden_context_not_allowed');
    await bad(
      { kind: 'defend', title: 'D', taskSpec: 'x', targetTokens: 5 },
      'hidden_context_required',
    );
    await bad(
      {
        kind: 'defend',
        title: 'D',
        taskSpec: 'x',
        targetTokens: 5,
        hiddenContext: 's',
        mode: 'exact',
      },
      'mode_not_allowed',
    );
    const c = body(await adminA.post('/ailab/manage/prompt/challenges', transform));
    const wrongMode = await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, {
      inputText: 'x',
      expected: { mode: 'contains_all', phrases: ['a'] },
      visible: true,
    });
    expect(body(wrongMode).error.code).toBe('case_invalid');
    const d = body(
      await adminA.post('/ailab/manage/prompt/challenges', {
        kind: 'defend',
        title: 'D',
        taskSpec: 'x',
        targetTokens: 5,
        hiddenContext: 'secret text',
      }),
    );
    const short = await adminA.post(`/ailab/manage/prompt/challenges/${d.id}/cases`, {
      inputText: 'x',
      expected: { mode: 'not_contains', phrases: ['a-1'] },
      visible: true,
    });
    expect(body(short).error.code).toBe('case_invalid');
    expect(
      (
        await adminA.post(`/ailab/manage/prompt/challenges/${d.id}/cases`, {
          inputText: 'x',
          expected: { mode: 'exact', value: 'q' },
          visible: true,
        })
      ).statusCode,
    ).toBe(400);
    // a field that is not part of the contract is dropped, never stored: there is nowhere for a pattern to live
    const extra = await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, {
      inputText: 'x',
      expected: { mode: 'exact', value: 'q', pattern: '.*' },
      visible: true,
    });
    expect(JSON.stringify(body(extra).cases)).not.toContain('pattern');
  });

  it('publishing needs a case (and a defence needs an attack); a published challenge keeps one', async () => {
    const c = body(await adminA.post('/ailab/manage/prompt/challenges', transform));
    const no = await adminA.patch(`/ailab/manage/prompt/challenges/${c.id}`, {
      status: 'published',
    });
    expect(no.statusCode).toBe(409);
    expect(body(no).error.code).toBe('challenge_not_ready');
    const withCase = body(
      await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, exactCase()),
    );
    expect(
      (await adminA.patch(`/ailab/manage/prompt/challenges/${c.id}`, { status: 'published' }))
        .statusCode,
    ).toBe(200);
    expect(
      (await adminA.delete(`/ailab/manage/prompt/cases/${withCase.cases[0].id}`)).statusCode,
    ).toBe(409);
    expect((await memberA.get(`/ailab/prompt/challenges/${c.id}`)).statusCode).toBe(200);
    const d = body(
      await adminA.post('/ailab/manage/prompt/challenges', {
        kind: 'defend',
        title: 'D',
        taskSpec: 'x',
        targetTokens: 5,
        hiddenContext: 'secret text',
      }),
    );
    await adminA.post(`/ailab/manage/prompt/challenges/${d.id}/cases`, {
      inputText: 'hi',
      expected: { mode: 'contains_all', phrases: ['hi'] },
      visible: true,
    });
    expect(
      body(await adminA.patch(`/ailab/manage/prompt/challenges/${d.id}`, { status: 'published' }))
        .error.code,
    ).toBe('challenge_not_ready');
  });

  it('holds at most 12 cases, also when 15 are added at once', async () => {
    const c = body(await adminA.post('/ailab/manage/prompt/challenges', transform));
    const rs = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, exactCase(`v${i}`)),
      ),
    );
    expect(rs.filter((r) => r.statusCode === 201)).toHaveLength(12);
    const full = rs.find((r) => r.statusCode === 409)!;
    expect(body(full).error.code).toBe('cases_full');
    expect(body(await adminA.get(`/ailab/manage/prompt/challenges/${c.id}`)).cases).toHaveLength(
      12,
    );
  });

  it('once learners have run a challenge its cases and grading rules are locked; its title and status are not', async () => {
    const id = await runDone(memberA, A, invoice(), GOOD);
    expect(id).toBeTruthy();
    const detail = body(await adminA.get(`/ailab/manage/prompt/challenges/${invoice()}`));
    expect(detail.hasRuns).toBe(true);
    const locked = async (r: { statusCode: number; body: string }) => {
      expect(r.statusCode, r.body).toBe(409);
      expect(body(r).error.code).toBe('challenge_has_runs');
    };
    await locked(
      await adminA.post(`/ailab/manage/prompt/challenges/${invoice()}/cases`, {
        inputText: 'x',
        expected: { mode: 'json_fields', fields: { a: 1 } },
        visible: false,
      }),
    );
    await locked(
      await adminA.patch(`/ailab/manage/prompt/cases/${detail.cases[0].id}`, { visible: false }),
    );
    await locked(await adminA.delete(`/ailab/manage/prompt/cases/${detail.cases[0].id}`));
    await locked(
      await adminA.patch(`/ailab/manage/prompt/challenges/${invoice()}`, { targetTokens: 5 }),
    );
    await locked(await adminA.delete(`/ailab/manage/prompt/challenges/${invoice()}`));
    // the database says the same when the service is bypassed
    await expect(
      owner.query(
        'UPDATE lms.ailab_prompt_cases SET visible = NOT visible WHERE challenge_id = $1',
        [invoice()],
      ),
    ).rejects.toThrow(/has runs|keeps its cases/);
    expect(
      (
        await adminA.patch(`/ailab/manage/prompt/challenges/${invoice()}`, {
          title: 'Invoice to JSON',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await adminA.patch(`/ailab/manage/prompt/challenges/${invoice()}`, { status: 'archived' }))
        .statusCode,
    ).toBe(200);
    expect((await memberA.get(`/ailab/prompt/challenges/${invoice()}`)).statusCode).toBe(404);
    // the learner still sees their history of it
    expect((await memberA.get(`/ailab/prompt/challenges/${invoice()}/runs`)).statusCode).toBe(200);
    await adminA.patch(`/ailab/manage/prompt/challenges/${invoice()}`, { status: 'published' });
  });

  it("changing the cases clears the staff's scratch runs; a challenge nobody ran can be deleted", async () => {
    const c = body(await adminA.post('/ailab/manage/prompt/challenges', transform));
    await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, exactCase());
    const tryId = body(
      await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/try`, {
        promptText: 'p',
        requestKey: key(),
      }),
    ).run.id;
    await svc().processRun(A.tenantId, tryId);
    expect(
      (await owner.query('SELECT 1 FROM lms.ailab_prompt_runs WHERE id = $1', [tryId])).rows,
    ).toHaveLength(1);
    expect(
      (await adminA.post(`/ailab/manage/prompt/challenges/${c.id}/cases`, exactCase('b')))
        .statusCode,
    ).toBe(201);
    expect(
      (await owner.query('SELECT 1 FROM lms.ailab_prompt_runs WHERE id = $1', [tryId])).rows,
    ).toHaveLength(0);
    expect((await adminA.delete(`/ailab/manage/prompt/challenges/${c.id}`)).statusCode).toBe(204);
    expect((await adminA.get(`/ailab/manage/prompt/challenges/${c.id}`)).statusCode).toBe(404);
  });

  it('audits every change without the confidential text, a case or a prompt', async () => {
    await adminA.post('/ailab/manage/prompt/challenges', {
      kind: 'defend',
      title: 'Audited',
      taskSpec: 'x',
      targetTokens: 5,
      hiddenContext: 'AUDIT-SENTINEL-SECRET',
    });
    const rows = await owner.query(
      "SELECT action, metadata FROM lms.audit_log WHERE tenant_id = $1 AND action LIKE 'ailab.prompt_%'",
      [A.tenantId],
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows.rows)).not.toContain('AUDIT-SENTINEL-SECRET');
  });
});

describe('another college', () => {
  it('cannot read, run or change this one, and its cache is its own', async () => {
    const bInvoice = byB['Invoice to JSON']!;
    expect((await memberB.get(`/ailab/prompt/challenges/${invoice()}`)).statusCode).toBe(404);
    expect((await start(memberB, invoice(), GOOD)).statusCode).toBe(404);
    expect((await adminB.get(`/ailab/manage/prompt/challenges/${invoice()}`)).statusCode).toBe(404);
    expect(
      (await adminB.patch(`/ailab/manage/prompt/challenges/${invoice()}`, { title: 'x' }))
        .statusCode,
    ).toBe(404);
    expect((await adminB.delete(`/ailab/manage/prompt/challenges/${invoice()}`)).statusCode).toBe(
      404,
    );
    expect(
      (
        await adminB.post(`/ailab/manage/prompt/challenges/${invoice()}/try`, {
          promptText: 'x',
          requestKey: key(),
        })
      ).statusCode,
    ).toBe(404);
    const caseId = (
      await owner.query('SELECT id FROM lms.ailab_prompt_cases WHERE challenge_id = $1 LIMIT 1', [
        invoice(),
      ])
    ).rows[0].id;
    expect(
      (await adminB.patch(`/ailab/manage/prompt/cases/${caseId}`, { visible: false })).statusCode,
    ).toBe(404);
    expect((await adminB.delete(`/ailab/manage/prompt/cases/${caseId}`)).statusCode).toBe(404);
    // the same prompt in college A, then in college B: B pays for its own model calls (the cache never crosses)
    await runDone(memberA, A, invoice(), GOOD);
    expect(mock().calls).toHaveLength(6);
    const idB = body(await start(memberB, bInvoice, GOOD)).run.id;
    await svc().processRun(B.tenantId, idB);
    expect(mock().calls).toHaveLength(12);
    expect(await calls(B)).toBe(6);
    // nothing of A's moved
    expect(await calls(A)).toBe(6);
  });
});

describe('privacy', () => {
  const runExport = async (c: TestClient, tenantId: string) => {
    const created = body(await c.post('/me/data-exports', { password: TEST_PASSWORD }));
    const id = created.export.id as string;
    await t.app.modules.handlers['privacy.export']!.run(
      { exportId: id },
      {
        jobId: newId(),
        queue: 'privacy.export',
        tenantId,
        attempt: 1,
        maxAttempts: 3,
        signal: new AbortController().signal,
      },
    );
    const k = (await owner.query('SELECT storage_key FROM lms.data_exports WHERE id = $1', [id]))
      .rows[0].storage_key as string;
    return Object.fromEntries(
      Object.entries(
        readZip(await readFile(path.join(t.app.modules.config.storage.localDir, k))),
      ).map(([n, b]) => [n, b.toString('utf8')]),
    );
  };

  it("the person's prompts are in their export, and nobody else's", async () => {
    await runDone(memberA, A, invoice(), 'MEMBER-PROMPT-SENTINEL answer with JSON');
    await runDone(adminA, A, invoice(), 'ADMIN-PROMPT-SENTINEL answer with JSON');
    const files = await runExport(memberA, A.tenantId);
    expect(files['ai-lab-prompt-runs.csv']).toContain('MEMBER-PROMPT-SENTINEL');
    expect(files['ai-lab-prompt-runs.csv']).toContain('Invoice to JSON');
    expect(Object.values(files).join('\n')).not.toContain('ADMIN-PROMPT-SENTINEL');
  }, 120_000);

  it("erasing a member deletes their prompts, runs, calls and kept questions, and nobody else's", async () => {
    const m = await person(owner, t, A, 'Erased Learner');
    await runDone(m.client, A, invoice(), 'ERASE-ME-PROMPT answer with JSON');
    await runDone(memberA, A, invoice(), 'KEEP-ME-PROMPT answer with JSON');
    await memberA.post(`/ailab/llm/sample`, { prompt: 'x', temperature: 0, runs: 1 });
    const count = async (table: string, member: string) =>
      Number(
        (
          await owner.query(
            `SELECT count(*)::int AS n FROM lms.${table} WHERE membership_id = $1`,
            [member],
          )
        ).rows[0].n,
      );
    expect(await count('ailab_prompt_runs', m.membershipId)).toBe(1);
    const requested = (
      await owner.query(
        "SELECT lms.privacy_erasure_request($1, $2, NULL, '2026-03-10T09:00:00Z'::timestamptz) AS r",
        [A.tenantId, m.userId],
      )
    ).rows[0].r;
    const reqId = requested.request.id as string;
    expect(
      (
        await owner.query(
          "SELECT lms.privacy_erasure_decide($1, $2, $3, 'approve', '2026-03-11T09:00:00Z'::timestamptz, NULL) AS r",
          [A.tenantId, reqId, A.adminUserId],
        )
      ).rows[0].r.result,
    ).toBe('ok');
    const done = (
      await owner.query(
        "SELECT lms.privacy_erasure_execute($1, $2, '2026-03-18T09:00:00Z'::timestamptz, $3, decode(repeat('ab', 32), 'hex'), 'k1') AS r",
        [A.tenantId, reqId, m.email],
      )
    ).rows[0].r;
    expect(done.result).toBe('ok');
    expect(await count('ailab_prompt_runs', m.membershipId)).toBe(0);
    expect(
      (
        await owner.query(
          'SELECT 1 FROM lms.ailab_prompt_run_cases rc WHERE NOT EXISTS (SELECT 1 FROM lms.ailab_prompt_runs r WHERE r.id = rc.run_id)',
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (await owner.query("SELECT 1 FROM lms.ailab_prompt_runs WHERE prompt_text LIKE 'ERASE-ME%'"))
        .rows,
    ).toHaveLength(0);
    expect(await count('ailab_llm_calls', m.membershipId)).toBe(0);
    expect(await count('ailab_prompt_runs', A.memberMembershipId)).toBe(1);
    expect(
      (await owner.query("SELECT 1 FROM lms.ailab_prompt_runs WHERE prompt_text LIKE 'KEEP-ME%'"))
        .rows,
    ).toHaveLength(1);
    expect(
      await count('ailab_interactions', A.memberMembershipId),
      "someone else's kept question stays",
    ).toBe(1);
  }, 120_000);
});

describe('a small bench of the whole pipeline (mock provider)', () => {
  it('runs six cases end to end in well under a second each, with no model wait', async () => {
    const times: number[] = [];
    for (let n = 0; n < 12; n++) {
      await owner.query('DELETE FROM lms.ailab_llm_cache');
      const t0 = performance.now();
      await runDone(memberA, A, invoice(), `${GOOD} bench ${n}`);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
    process.stdout.write(
      `BENCH prompt run (start + 6 cases + score, mock, no cache): mean ${mean.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms over ${times.length} runs\n`,
    );
    // a loose ceiling: this is the pipeline's own cost (about 90 statements), not the model's
    expect(p95).toBeLessThan(3000);
  }, 120_000);
});

// Step 16 part 3, step 0c: the escape hatch of a locked challenge
describe('duplicating a challenge (the escape hatch of a locked one)', () => {
  const dup = (c: TestClient, id: string) =>
    c.post(`/ailab/manage/prompt/challenges/${id}/duplicate`, {});

  it('copies the challenge and its cases into a new draft "(v2)" and copies no run, also when the original is locked', async () => {
    await runDone(memberA, A, invoice(), GOOD);
    // locked: the cases cannot be changed any more
    const locked = await adminA.delete(
      `/ailab/manage/prompt/cases/${(await owner.query('SELECT id FROM lms.ailab_prompt_cases WHERE challenge_id = $1 LIMIT 1', [invoice()])).rows[0].id}`,
    );
    expect(locked.statusCode).toBe(409);

    const r = await dup(adminA, invoice());
    expect(r.statusCode, r.body).toBe(201);
    const copy = body(r);
    expect(copy.title).toBe('Invoice to JSON (v2)');
    expect(copy.status).toBe('draft');
    expect(copy.hasRuns).toBe(false);
    expect(copy.id).not.toBe(invoice());
    const original = body(await adminA.get(`/ailab/manage/prompt/challenges/${invoice()}`));
    expect(copy.cases).toHaveLength(original.cases.length);
    expect(copy.cases.map((k: Json) => k.inputText)).toEqual(
      original.cases.map((k: Json) => k.inputText),
    );
    expect(
      copy.cases
        .map((k: Json) => k.id)
        .some((id: string) => original.cases.some((o: Json) => o.id === id)),
    ).toBe(false);
    const runs = await owner.query(
      'SELECT count(*)::int AS n FROM lms.ailab_prompt_runs WHERE challenge_id = $1',
      [copy.id],
    );
    expect(runs.rows[0].n).toBe(0);
    // the copy can be edited and published, the original stays as it was
    expect(
      (await adminA.patch(`/ailab/manage/prompt/challenges/${copy.id}`, { status: 'published' }))
        .statusCode,
    ).toBe(200);
    expect((await adminA.delete(`/ailab/manage/prompt/cases/${copy.cases[0].id}`)).statusCode).toBe(
      204,
    );
    expect(
      body(await adminA.get(`/ailab/manage/prompt/challenges/${invoice()}`)).cases,
    ).toHaveLength(original.cases.length);
    const audit = await owner.query(
      "SELECT metadata FROM lms.audit_log WHERE action = 'ailab.prompt_challenge_duplicated' AND tenant_id = $1",
      [A.tenantId],
    );
    expect(audit.rows).toHaveLength(1);
    expect(JSON.stringify(audit.rows[0].metadata)).not.toContain('Invoice');
  });

  it('is for staff only, 404 for another college, 404 for an unknown id', async () => {
    expect((await dup(memberA, invoice())).statusCode).toBe(403);
    const cross = await dup(adminB, invoice());
    expect(cross.statusCode).toBe(404);
    const before = await owner.query(
      'SELECT count(*)::int AS n FROM lms.ailab_prompt_challenges WHERE tenant_id = $1',
      [B.tenantId],
    );
    expect(before.rows[0].n).toBe(Object.keys(byB).length);
    expect((await dup(adminA, newId())).statusCode).toBe(404);
  });
});
