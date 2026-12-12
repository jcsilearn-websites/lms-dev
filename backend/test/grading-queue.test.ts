// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import {
  addAssessment,
  addQuestion,
  type Exam,
  exam,
  fixed,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import type { TestClient } from './client';
import { doc, type Json, loginAs, ok, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// A grader's own queue (what the trainer screens read): only the caller's courses, filtered by their own batches and by
// assessment, "graded by" and "graded at" on the script, nothing across colleges, and the round-trip budgets.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let e: Exam;
let other: Exam;
let eB: Exam;
let item: Json;
let batch: { batchId: string };
const attempts: string[] = [];

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'gq-a');
  B = await createAuthFixture(owner, 'gq-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  const st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 2);
  other = await exam(owner, t, A, admin, st, 1);
  eB = await exam(owner, t, B, adminB, await structure(adminB), 1);
  const essay = await addQuestion(e.instructor.client, e.courseId, {
    type: 'essay',
    stem: doc('Explain'),
  });
  item = await addAssessment(e, { title: 'Written', settings: {}, slots: [fixed(essay.id, 5)] });
  for (const learner of e.learners) {
    const { attemptId } = await startAttempt(e, learner, item.id);
    ok(
      await save(e, learner, attemptId, [
        { position: 1, answer: { t: 'my words' }, rev: 1, at: Date.now() },
      ]),
    );
    ok(await submit(e, learner, attemptId));
    attempts.push(attemptId);
  }
  // the batch holds only the first learner; the instructor trains it
  batch = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] });
  ok(
    await admin.post(`/training-batches/${batch.batchId}/trainers`, {
      membershipId: e.instructor.membershipId,
      participation: 'instructor',
    }),
  );
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const queue = async (c: TestClient, query = '') => ok(await c.get(`/me/grading-queue${query}`));
const ids = (page: Json) => page.items.map((x: Json) => x.attemptId);

describe('the queue', () => {
  it('holds what waits in the caller’s courses, oldest first, for instructors and assistants', async () => {
    const page = await queue(e.instructor.client);
    expect(ids(page)).toEqual(attempts);
    expect(page.items[0]).toMatchObject({
      offeringId: e.offeringId,
      itemId: item.id,
      title: 'Written',
      learnerName: 'Learner1',
      pendingManual: 1,
    });
    expect(ids(await queue(e.assistant.client))).toEqual(attempts);
    const first = await queue(e.instructor.client, '?limit=1');
    expect(ids(first)).toEqual([attempts[0]]);
    expect(ids(await queue(e.instructor.client, `?limit=1&after=${first.nextCursor}`))).toEqual([
      attempts[1],
    ]);
  });

  it('is empty for a learner, for another course and for another college', async () => {
    for (const c of [e.learners[0]!.client, other.instructor.client, eB.instructor.client, admin]) {
      expect((await queue(c)).items).toEqual([]);
      expect((await queue(c, `?itemId=${item.id}&batchId=${batch.batchId}`)).items).toEqual([]);
    }
    expect(ok(await eB.instructor.client.get('/me/teaching-options'))).toEqual({
      batches: [],
      assessments: [],
    });
  });

  it('filters by the caller’s own batch and by assessment', async () => {
    const options = ok(await e.instructor.client.get('/me/teaching-options'));
    expect(options.batches).toMatchObject([{ batchId: batch.batchId, name: 'Batch 1' }]);
    expect(options.assessments).toMatchObject([{ itemId: item.id, title: 'Written' }]);
    expect(ids(await queue(e.instructor.client, `?batchId=${batch.batchId}`))).toEqual([
      attempts[0],
    ]);
    // the assistant does not train the batch: its filter shows them nothing
    expect((await queue(e.assistant.client, `?batchId=${batch.batchId}`)).items).toEqual([]);
    expect(ids(await queue(e.instructor.client, `?itemId=${item.id}`))).toEqual(attempts);
  });

  it('moves a marked attempt to "graded" and the script says who marked it and when', async () => {
    const A1 = `/offerings/${e.offeringId}/attempts/${attempts[0]}`;
    ok(await e.assistant.client.put(`${A1}/questions/1/grade`, { score: 4 }));
    expect(ids(await queue(e.instructor.client))).toEqual([attempts[1]]);
    expect(ids(await queue(e.instructor.client, '?state=graded'))).toEqual([attempts[0]]);
    const script = ok(await e.instructor.client.get(`${A1}/grading`));
    expect(script.questions[0]).toMatchObject({ state: 'graded', gradedByName: 'Assistant' });
    expect(Date.parse(script.questions[0].gradedAt)).not.toBeNaN();
  });

  it('ONE TRUTH: the "waiting to grade" figure of the instructor home equals the length of the grading queue', async () => {
    const waiting = (await queue(e.instructor.client)).items.length;
    const teaching = ok(await e.instructor.client.get('/me/teaching/dashboard'));
    const mine = teaching.offerings.find((o: Json) => o.offeringId === e.offeringId);
    expect(mine.backlogAttempts).toBe(waiting);
    expect(waiting).toBe(attempts.length - 1); // one was marked in the test above
  });

  it('keeps its round-trip budget', async () => {
    for (const path of ['/me/teaching-options', `/me/grading-queue?batchId=${batch.batchId}`]) {
      t.statements.reset();
      ok(await e.instructor.client.get(path));
      expect(t.statements.count, path).toBeLessThanOrEqual(4);
    }
  });
});
