// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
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
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { award, event, refreshBoards } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// Step 15 C.2: boards of one batch or program of one college, read from rows a job builds; anonymous unless the learner asks to be named.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;
let p: { programId: string; batchId: string };

const N = 6;
const board = (c: TestClient, query = '', kind = 'batch') =>
  c.get(`/leaderboards/${kind}/${kind === 'batch' ? p.batchId : p.programId}${query}`);
const give = async (learner: number, times: number, at: string) => {
  for (let i = 0; i < times; i++)
    await event(owner, {
      tenantId: A.tenantId,
      membershipId: e.learners[learner]!.membershipId,
      offeringId: e.offeringId,
      at,
    });
};
const run = async () => {
  await award(t);
  await refreshBoards(t);
};

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'lb-a');
  B = await createAuthFixture(owner, 'lb-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, N);
  p = await programWithBatch(admin, e, { learners: e.learners.map((l) => l.membershipId) });
  // XP this week: learner 0 has 30, learners 1 and 2 have 20 each (2 reached it first), learner 3 has 10, 4 and 5 none
  // all four instants lie inside the CURRENT week of the college (IST, no daylight saving), also in the first seconds of a Monday
  const now = Date.now();
  const ist = 5.5 * 3_600_000;
  const day = Math.floor((now + ist) / 86_400_000);
  const monday = (day - ((day + 3) % 7)) * 86_400_000 - ist; // day 0 of the epoch was a Thursday
  const span = Math.min(30_000, now - monday);
  const ago = (seconds: number) => new Date(now - (span * seconds) / 30).toISOString();
  await give(0, 3, ago(30));
  await give(1, 2, ago(10));
  await give(2, 2, ago(20));
  await give(3, 1, ago(5));
  await run();
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

const ranks = (page: Json) => (page.items as Json[]).map((i) => [i.rank, i.xp, i.isMe]);

describe('the board', () => {
  it('ranks by XP, then by who got there first, with a rank for everyone, and names nobody who did not ask', async () => {
    const page = ok(await board(e.learners[1]!.client));
    expect(ranks(page)).toEqual([
      [1, 30, false],
      [2, 20, false], // learner 2: same XP, reached earlier
      [3, 20, true], // the caller
      [4, 10, false],
      [5, 0, false],
      [6, 0, false],
    ]);
    expect(page.me).toEqual({ rank: 3, xp: 20 });
    expect(page.asOf).not.toBeNull();
    // others are anonymous; the caller reads their own name
    expect(page.items.map((i: Json) => i.displayName)).toEqual([
      null,
      null,
      'Learner2',
      null,
      null,
      null,
    ]);
    // the order of equal scores is the same every time
    await owner.query(
      'INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id) VALUES ($1, $2, $3)',
      [A.tenantId, 'batch', p.batchId],
    );
    await refreshBoards(t);
    expect(ok(await board(e.learners[1]!.client)).items).toEqual(page.items);
    // no id of anybody is in the answer
    const text = JSON.stringify(page);
    for (const l of e.learners) expect(text).not.toContain(l.membershipId);
  });

  it('shows a name only after its owner asks, at once, to everyone including staff; and hides it again at once', async () => {
    const [first, second] = [e.learners[0]!, e.learners[1]!];
    expect(ok(await first.client.get('/me/leaderboard-preference'))).toEqual({ showName: false });
    const names = async () =>
      ok(await board(second.client)).items.map((i: Json) => i.displayName)[0];
    expect(await names()).toBeNull(); // this also fills the cache
    ok(await first.client.put('/me/leaderboard-preference', { showName: true }));
    expect(await names()).toBe('Learner1');
    expect(ok(await board(admin)).items[0].displayName).toBe('Learner1');
    expect(ok(await board(admin)).items[1].displayName).toBeNull();
    ok(await first.client.put('/me/leaderboard-preference', { showName: false }));
    expect(await names()).toBeNull();
  });

  it('pages by rank (keyset) and keeps the caller position on every page', async () => {
    const me = e.learners[3]!.client;
    const one = ok(await board(me, '?limit=2'));
    expect(one.items.map((i: Json) => i.rank)).toEqual([1, 2]);
    expect(one.nextCursor).toBe(2);
    const two = ok(await board(me, `?limit=2&after=${one.nextCursor}`));
    expect(two.items.map((i: Json) => i.rank)).toEqual([3, 4]);
    expect(two.me).toEqual({ rank: 4, xp: 10 });
    const three = ok(await board(me, `?limit=2&after=${two.nextCursor}`));
    expect(three.items.map((i: Json) => i.rank)).toEqual([5, 6]);
    expect(three.nextCursor).toBeNull();
  });

  it('has a weekly board that is empty once the week has passed, and an all-time one that keeps the numbers', async () => {
    const week = ok(await board(e.learners[0]!.client, '?period=week'));
    expect(week.items[0]).toMatchObject({ rank: 1, xp: 30 });
    // as the board looks when it was last built two weeks ago and no job ran since
    await owner.query(
      'UPDATE lms.leaderboard_state SET week_start = week_start - 14, version = version + 1 WHERE tenant_id = $1',
      [A.tenantId],
    );
    expect(ok(await board(e.learners[0]!.client, '?period=week'))).toMatchObject({
      items: [],
      me: null,
    });
    expect(ok(await board(e.learners[0]!.client)).items[0].xp).toBe(30);
    // the next run sees the new week and builds it again
    await refreshBoards(t);
    expect(ok(await board(e.learners[0]!.client, '?period=week')).items[0].xp).toBe(30);
  });

  it('a later week counts only that week', async () => {
    const nextWeek = new Date(Date.now() + 7 * 86_400_000);
    await refreshBoards(t, nextWeek); // nothing marked, but every board is from an earlier week
    const rows = await owner.query(
      "SELECT max(xp)::int AS m FROM lms.leaderboard_rows WHERE tenant_id = $1 AND period = 'week'",
      [A.tenantId],
    );
    expect(rows.rows[0].m).toBe(0);
    await owner.query(
      "UPDATE lms.leaderboard_state SET week_start = '2000-01-03' WHERE tenant_id = $1",
      [A.tenantId],
    );
    await refreshBoards(t);
  });

  it('new XP appears after the refresh, also past the cached first page', async () => {
    const me = e.learners[5]!;
    expect(ok(await board(me.client)).me).toEqual({ rank: 6, xp: 0 });
    await give(5, 5, new Date().toISOString());
    await run();
    const after = ok(await board(me.client));
    expect(after.me).toEqual({ rank: 1, xp: 50 });
    expect(after.items[0]).toMatchObject({ rank: 1, xp: 50, isMe: true });
    expect(ok(await board(me.client, '', 'program')).me).toEqual({ rank: 1, xp: 50 });
  });

  it('lists my boards with my position', async () => {
    const mine = ok(await e.learners[0]!.client.get('/me/leaderboards')).boards;
    expect(mine.map((b: Json) => [b.kind, b.title])).toEqual([
      ['batch', 'Batch 1'],
      ['program', 'Employability'],
    ]);
    expect(mine[0].all.xp).toBe(30);
    expect(mine[0].asOf).not.toBeNull();
  });
});

describe('who may look', () => {
  it('the learners, trainers and administrators of this college only', async () => {
    const outsider = await person(owner, t, A, 'Outsider');
    expect(errorCode(await board(outsider.client))).toBe('leaderboard_not_found');
    expect((await board(outsider.client, '', 'program')).statusCode).toBe(404);
    expect(ok(await outsider.client.get('/me/leaderboards')).boards).toEqual([]);
    expect((await board(admin)).statusCode).toBe(200);
    // a trainer of the batch
    const trainer = await person(owner, t, A, 'Trainer');
    ok(
      await admin.post(`/training-batches/${p.batchId}/trainers`, {
        membershipId: trainer.membershipId,
        participation: 'instructor',
      }),
    );
    expect(ok(await board(trainer.client)).me).toBeNull();
    // another college: its administrator and its learners see nothing of this one
    expect(errorCode(await board(adminB))).toBe('leaderboard_not_found');
    expect((await board(adminB, '', 'program')).statusCode).toBe(404);
    const theirs = await person(owner, t, B, 'Theirs');
    expect((await board(theirs.client)).statusCode).toBe(404);
  });
});
