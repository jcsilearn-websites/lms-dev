// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { loginAs, ok, type Structure, structure } from './courses-helpers';
import { award, complete, refreshBoards, runJob, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// QUERY BUDGETS of step 15 C (see query-budget.test.ts for the rules). Each number is the MEASURED count of statements and is the
// ceiling: session lookup (1) + BEGIN with the tenant (1) + the work + COMMIT (1). A read of a learner is one statement (4). The
// numbers above 4 and why:
//   - a board page on a cold cache reads who may look and where the caller stands, then the page (5); from the cache it is 4;
//   - recommendations on a cold cache check the enrolment, then compute (5); from the cache 4;
//   - a write and its audit row are two statements (5); a settings PATCH locks, reads, writes, audits (7);
//   - the badge list first makes sure a college without badges has the starting set (5).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let st: Structure;
let e: Exam;
let p: { programId: string; batchId: string };
let assessmentItem: string;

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
};

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'rw-bud');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 6);
  const skills = await defaultSkills(admin);
  const z = await quiz(e, [
    { stem: 'Budget question', options: ['right', 'wrong'], correct: 0, points: 1 },
  ]);
  assessmentItem = z.item.id;
  ok(
    await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: z.questions[0]!.id,
      tags: [{ skillId: skills.communication!.id, weight: 1 }],
    }),
  );
  p = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
    skills: [{ skillId: skills.communication!.id, levels: [{ name: 'Beginner', minPercent: 0 }] }],
  });
  const reading = await textItem(e, 'Budget reading');
  ok(
    await admin.put('/skill-tags', {
      targetKind: 'content_item',
      targetId: reading.id,
      tags: [{ skillId: skills.communication!.id, weight: 1 }],
    }),
  );
  await z.take(0, ['wrong']);
  for (const i of [0, 1, 2]) ok(await complete(e, i, reading.id));
  await award(t);
  await t.app.modules.skills.service.refreshTenant(A.tenantId);
  await refreshBoards(t);
  await runJob(t, 'cohorts.refresh');
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('query budgets: XP, boards, recommendations, program numbers', () => {
  it('stays within every budget', async () => {
    const me = e.learners[0]!.client;
    // the first request of a client pays nothing extra here: the clients signed in during the setup
    await run('GET /me/programs', () => me.get('/me/programs'), 4);
    await run('GET /me/programs/:id', () => me.get(`/me/programs/${p.programId}`), 4);
    // BEGIN, the enrolment with the time of the scores, the scores, COMMIT
    await run('GET /me/programs/:id/skills', () => me.get(`/me/programs/${p.programId}/skills`), 5);
    await run('GET /me/rewards', () => me.get('/me/rewards'), 4);
    await run('GET /me/rewards/ledger', () => me.get('/me/rewards/ledger'), 4);
    await run('GET /me/leaderboards', () => me.get('/me/leaderboards'), 4);
    const board = `/leaderboards/batch/${p.batchId}`;
    await run('GET board (cold)', () => me.get(board), 5);
    await run('GET board (cached)', () => me.get(board), 4);
    await run('GET board (later page)', () => me.get(`${board}?limit=2&after=2`), 5);
    await run('GET /me/leaderboard-preference', () => me.get('/me/leaderboard-preference'), 4);
    await run(
      'PUT /me/leaderboard-preference',
      () => me.put('/me/leaderboard-preference', { showName: true }),
      5,
    );
    const recs = `/me/programs/${p.programId}/recommendations`;
    await run('GET recommendations (cold)', () => me.get(recs), 5);
    await run('GET recommendations (cached)', () => me.get(recs), 4);

    await run('GET /badges', () => admin.get('/badges'), 5);
    let badgeId = '';
    await run(
      'POST /badges',
      async () => {
        const r = await admin.post('/badges', {
          key: 'budget',
          name: 'Budget',
          metric: 'total_xp',
          threshold: 5,
        });
        badgeId = r.json().id;
        return r;
      },
      5,
    );
    await run('PATCH /badges/:id', () => admin.patch(`/badges/${badgeId}`, { name: 'B2' }), 5);
    await run('GET /rewards/settings', () => admin.get('/rewards/settings'), 4);
    await run(
      'PATCH /rewards/settings',
      () => admin.patch('/rewards/settings', { itemPoints: 12 }),
      7,
    );
    await run('GET /recommendations/settings', () => admin.get('/recommendations/settings'), 4);
    await run(
      'PATCH /recommendations/settings',
      () => admin.patch('/recommendations/settings', { maxItems: 4 }),
      7,
    );
    await run(
      'PUT placement',
      () => admin.put(`/training-programs/${p.programId}/placement`, { itemId: assessmentItem }),
      6,
    );
    await run(
      'GET program analytics',
      () => admin.get(`/training-programs/${p.programId}/analytics`),
      4,
    );
    await run(
      'GET batch analytics',
      () => admin.get(`/training-batches/${p.batchId}/analytics`),
      4,
    );
    expect(over).toEqual([]);
  }, 120_000);
});
