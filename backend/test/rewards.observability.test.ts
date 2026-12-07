// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTelemetry, installTelemetry, type Telemetry } from '../src/core/telemetry';
import { createJobRunner } from '../src/modules/jobs';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import { loginAs, ok, structure } from './courses-helpers';
import { complete, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// Step 15 D: the award path and the three new scheduled jobs are visible: a span per job with the service call below it, and counters
// that say how much was done. The jobs run through the REAL job runner, as in the worker. No personal data on a span or a label.

const JOBS = ['rewards.award', 'leaderboards.refresh', 'cohorts.refresh'] as const;

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let telemetry: Telemetry;
let e: Exam;

beforeAll(async () => {
  owner = testOwnerPool(4);
  telemetry = createTelemetry({ serviceName: 'lms-test', inMemorySpans: true });
  installTelemetry(telemetry);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'ro-a');
  await t.app.ready();
  const admin = await loginAs(t, A.host, A.adminEmail);
  e = await exam(owner, t, A, admin, await structure(admin), 2);
  const reading = await textItem(e, 'A reading');
  await programWithBatch(admin, e, { learners: e.learners.map((l) => l.membershipId) });
  for (const i of [0, 1]) ok(await complete(e, i, reading.id));
}, 180_000);
afterAll(async () => {
  installTelemetry(null);
  await telemetry.shutdown();
  await t.close();
  await owner.end();
});

async function runThroughTheQueue(queue: (typeof JOBS)[number]): Promise<void> {
  const jobs = t.app.modules.jobs.service;
  const runner = createJobRunner({
    jobs,
    config: { ...jobs.config, pollIntervalMs: 50, pollMaxIntervalMs: 100 },
    handlers: { [queue]: t.app.modules.handlers[queue]! },
    workerId: `observe-${queue}`,
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });
  const id = (
    await owner.query(
      `INSERT INTO lms.jobs (id, queue, tenant_id, payload, max_attempts)
       VALUES (lms.uuid_v7(), $1, NULL, '{}'::jsonb, 1) RETURNING id`,
      [queue],
    )
  ).rows[0].id as string;
  runner.start();
  try {
    const end = Date.now() + 20_000;
    for (;;) {
      const status = (await owner.query('SELECT status FROM lms.jobs WHERE id = $1', [id])).rows[0]
        ?.status;
      if (status === 'completed') break;
      if (status === 'dead' || Date.now() > end) throw new Error(`${queue}: ${status}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  } finally {
    await runner.stop(1000);
  }
}

/** the value of a counter, summed over its labels that contain `label` */
async function counterValue(name: string, label = ''): Promise<number> {
  const text = await telemetry.renderMetrics();
  return text
    .split('\n')
    .filter((l) => new RegExp(`^${name}(\\{| )`).test(l) && l.includes(label))
    .reduce((n, l) => n + Number(l.slice(l.lastIndexOf(' ') + 1)), 0);
}

describe('the new jobs in traces and metrics', () => {
  it('each run is a job span with the service call below it, and counts what it did', async () => {
    for (const queue of JOBS) await runThroughTheQueue(queue);
    await telemetry.forceFlush();
    const spans = telemetry.getSpans();
    const named = (name: string) => spans.filter((s) => s.name === name);
    for (const [queue, service] of [
      ['rewards.award', 'rewards.award'],
      ['leaderboards.refresh', 'rewards.refreshBoards'],
      ['cohorts.refresh', 'cohorts.refresh'],
    ] as const) {
      const job = named(`job ${queue}`).at(-1);
      expect(job, spans.map((s) => s.name).join(', ')).toBeDefined();
      expect(job!.attributes['job.queue']).toBe(queue);
      const child = named(service).find(
        (s) => s.parentSpanContext?.spanId === job!.spanContext().spanId,
      );
      expect(child, `${service} under job ${queue}`).toBeDefined();
      expect(await counterValue('lms_jobs_total', `queue="${queue}"`)).toBeGreaterThanOrEqual(1);
    }
    // two completed items, one batch board and one program board, one batch scope and one program scope
    expect(await counterValue('lms_xp_awards_total')).toBe(2);
    expect(await counterValue('lms_leaderboard_rebuilds_total')).toBe(2);
    expect(await counterValue('lms_cohort_rollups_total')).toBe(2);
  }, 90_000);

  it('the cached reads say hit or miss', async () => {
    const before = await counterValue('lms_leaderboard_cache_total');
    const boards = ok(await e.learners[0]!.client.get('/me/leaderboards')).boards;
    for (let i = 0; i < 2; i++)
      ok(await e.learners[0]!.client.get(`/leaderboards/batch/${boards[0].boardId}`));
    expect(await counterValue('lms_leaderboard_cache_total')).toBe(before + 2);
    expect(
      await counterValue('lms_leaderboard_cache_total', 'result="hit"'),
    ).toBeGreaterThanOrEqual(1);
  });

  it('no span and no metric label carries a person', async () => {
    await telemetry.forceFlush();
    const all =
      JSON.stringify(telemetry.getSpans().map((s) => ({ n: s.name, a: s.attributes }))) +
      (await telemetry.renderMetrics());
    for (const l of e.learners) expect(all).not.toContain(l.membershipId);
    expect(all).not.toContain('Learner1');
  });
});
