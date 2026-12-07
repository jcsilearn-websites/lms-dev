// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import {
  errorCode,
  type Json,
  loginAs,
  ok,
  type Person,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { award, complete, runJob, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// Step 15 C.4: program and batch numbers from rollup rows, with "as of", a cohort minimum of 5, and trainers limited to their batches.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;
let p: { programId: string; batchId: string };
let small: string;
let trainer: Person;
let items: Json[];

const programOf = (c: TestClient) => c.get(`/training-programs/${p.programId}/analytics`);
const batchOf = (c: TestClient, id: string) => c.get(`/training-batches/${id}/analytics`);
const rows = async () =>
  (
    await owner.query(
      `SELECT batch_id, learners, completed, certificates, xp_total::int, active_week, on_streak
         FROM lms.program_stats WHERE tenant_id = $1 ORDER BY batch_id`,
      [A.tenantId],
    )
  ).rows;

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'co-a');
  B = await createAuthFixture(owner, 'co-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 8);
  items = [await textItem(e, 'First reading'), await textItem(e, 'Second reading')];
  // the first batch has six learners, the second only two
  p = await programWithBatch(admin, e, {
    learners: e.learners.slice(0, 6).map((l) => l.membershipId),
  });
  const second = ok(
    await admin.post(`/training-programs/${p.programId}/batches`, {
      requestKey: randomUUID(),
      name: 'Small batch',
      startDate: '2027-01-10',
    }),
  );
  small = second.id;
  ok(
    await admin.post(`/training-batches/${small}/learners`, {
      membershipIds: e.learners.slice(6).map((l) => l.membershipId),
    }),
  );
  trainer = await person(owner, t, A, 'Trainer');
  ok(
    await admin.post(`/training-batches/${p.batchId}/trainers`, {
      membershipId: trainer.membershipId,
      participation: 'instructor',
    }),
  );
  for (const i of [0, 1, 2]) ok(await complete(e, i, items[0]!.id));
  ok(await complete(e, 0, items[1]!.id));
  await award(t);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('program numbers', () => {
  it('say nothing before the first run, and carry "as of" after it', async () => {
    expect(ok(await programOf(admin))).toMatchObject({ asOf: null, learners: 0, summary: null });
    await runJob(t, 'cohorts.refresh');
    const r = ok(await batchOf(admin, p.batchId));
    expect(r.asOf).not.toBeNull();
    expect(r).toMatchObject({ learners: 6, suppressed: false, batchId: p.batchId });
    expect(r.summary).toMatchObject({
      completed: 0,
      completionRate: 0,
      certificates: 0,
      xpTotal: 40,
      xpWeek: 40,
      activeThisWeek: 3,
      onStreak: 3,
    });
    // drop-off by item, in course order
    expect(r.items.map((i: Json) => [i.title, i.completed, i.completionRate])).toEqual([
      ['First reading', 3, 50],
      ['Second reading', 1, 16.7],
    ]);
    expect(ok(await programOf(admin))).toMatchObject({ learners: 8, batchId: null });
  });

  it('give only the head count for fewer than five learners', async () => {
    const r = ok(await batchOf(admin, small));
    expect(r).toMatchObject({
      learners: 2,
      suppressed: true,
      summary: null,
      items: [],
      skills: [],
    });
  });

  it('a second run changes nothing, and an interrupted one resumes', async () => {
    const before = await rows();
    await owner.query("UPDATE lms.program_stats SET computed_at = '2000-01-01T00:00:00Z'");
    // one scope per statement: three calls of the database function finish the three scopes
    const one = async () =>
      (await owner.query('SELECT lms.program_stats_run($1, now(), 900, 1) AS r', [A.tenantId]))
        .rows[0].r;
    expect(await one()).toEqual({ scopes: 1, remaining: 2 });
    expect(await one()).toEqual({ scopes: 1, remaining: 1 });
    expect(await one()).toEqual({ scopes: 1, remaining: 0 });
    expect(await one()).toEqual({ scopes: 0, remaining: 0 });
    expect(await rows()).toEqual(before);
  });
});

describe('who may see them', () => {
  it('a trainer sees their own batch and nothing else', async () => {
    expect(ok(await batchOf(trainer.client, p.batchId)).learners).toBe(6);
    expect(errorCode(await batchOf(trainer.client, small))).toBe('batch_not_found');
    expect((await programOf(trainer.client)).statusCode).toBe(403);
  });

  it('a learner and another college see nothing', async () => {
    expect((await batchOf(e.learners[0]!.client, p.batchId)).statusCode).toBe(404);
    expect((await programOf(e.learners[0]!.client)).statusCode).toBe(403);
    expect(errorCode(await batchOf(adminB, p.batchId))).toBe('batch_not_found');
    expect(errorCode(await programOf(adminB))).toBe('program_not_found');
  });
});
