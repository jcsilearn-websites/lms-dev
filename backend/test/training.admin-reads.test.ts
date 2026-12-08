// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { loginAs, ok, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// What the administrator's screens read: the trainers of a batch and the counts of spoken answers. Nothing across colleges,
// nothing for a member, and the round-trip budgets.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let e: Exam;
let batchId: string;

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' } });
  A = await createAuthFixture(owner, 'ar-a');
  B = await createAuthFixture(owner, 'ar-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  e = await exam(owner, t, A, admin, await structure(admin), 1);
  ({ batchId } = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] }));
  ok(
    await admin.post(`/training-batches/${batchId}/trainers`, {
      membershipId: e.instructor.membershipId,
      participation: 'instructor',
    }),
  );
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('the trainers of a batch', () => {
  it('are listed for an administrator of the same college only', async () => {
    const list = ok(await admin.get(`/training-batches/${batchId}/trainers`));
    expect(list.items).toMatchObject([
      { membershipId: e.instructor.membershipId, participation: 'instructor' },
    ]);
    expect((await adminB.get(`/training-batches/${batchId}/trainers`)).statusCode).toBe(404);
    expect(
      (await e.instructor.client.get(`/training-batches/${batchId}/trainers`)).statusCode,
    ).toBe(403);
  });
  it('costs one transaction', async () => {
    t.statements.reset();
    ok(await admin.get(`/training-batches/${batchId}/trainers`));
    expect(t.statements.count).toBeLessThanOrEqual(5);
  });
});

describe('the recording counts', () => {
  const none = {
    kept: 0,
    waitingForUpload: 0,
    waitingForRemoval: 0,
    removed: { erased: 0, rejected: 0, abandoned: 0 },
  };
  it('are the college’s own, and only for those who decide erasures', async () => {
    expect(ok(await admin.get('/recordings/status'))).toEqual(none);
    expect(ok(await adminB.get('/recordings/status'))).toEqual(none);
    expect((await e.instructor.client.get('/recordings/status')).statusCode).toBe(403);
    t.statements.reset();
    ok(await admin.get('/recordings/status'));
    expect(t.statements.count).toBeLessThanOrEqual(4);
  });
});
