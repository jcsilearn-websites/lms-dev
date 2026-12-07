// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rebuildRewards } from '../src/cli/rewards-rebuild';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { errorCode, loginAs, ok, type Structure, structure } from './courses-helpers';
import { award, complete, event, ledger, textItem, totals } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, getTestDatabases, testOwnerPool } from './support';
import { programWithBatch, quiz } from './training-helpers';

// Step 15 C.1 (ADR 0030): XP is an append-only ledger with one row per (learner, source type, source id); totals, streaks and badges are
// derived from it; every day is the college-local day.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'xp-a');
  B = await createAuthFixture(owner, 'xp-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

const rewards = async (c: TestClient) => ok(await c.get('/me/rewards'));
const settings = (patch: Record<string, number>) => admin.patch('/rewards/settings', patch);

describe('awards from completions', () => {
  let e: Exam;
  beforeAll(async () => {
    e = await exam(owner, t, A, admin, st, 3);
  }, 120_000);

  it('a completed item is awarded once: not again by a repeat, an undo and redo, a replayed event or a second run', async () => {
    const item = await textItem(e, 'Reading one');
    const me = e.learners[0]!;
    ok(await complete(e, 0, item.id));
    // nothing is awarded on the request path
    expect(await ledger(owner, me.membershipId)).toEqual([]);
    expect((await award(t)).awards).toBeGreaterThanOrEqual(1);
    expect(await ledger(owner, me.membershipId)).toEqual([
      expect.objectContaining({ source_type: 'item', source_id: item.id, points: 10 }),
    ]);

    ok(await me.client.delete(`/offerings/${e.offeringId}/items/${item.id}/progress/complete`));
    ok(await complete(e, 0, item.id));
    await event(owner, {
      tenantId: A.tenantId,
      membershipId: me.membershipId,
      sourceId: item.id,
      at: new Date().toISOString(),
    });
    await award(t);
    await award(t);
    expect(await ledger(owner, me.membershipId)).toHaveLength(1);
    expect(await rewards(me.client)).toMatchObject({
      totalXp: 10,
      itemsCompleted: 1,
      currentStreak: 1,
      longestStreak: 1,
      badges: [expect.objectContaining({ key: 'first-step' })],
    });
    const page = ok(await me.client.get('/me/rewards/ledger?limit=1'));
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  }, 60_000);

  it('two award runs at the same moment write one row per completion', async () => {
    const me = e.learners[1]!;
    for (let i = 0; i < 5; i++)
      await event(owner, {
        tenantId: A.tenantId,
        membershipId: me.membershipId,
        at: '2027-02-01T05:00:00Z',
      });
    const now = new Date('2027-02-01T06:00:00Z');
    await Promise.all([award(t, now), award(t, now), award(t, now)]);
    expect(await ledger(owner, me.membershipId)).toHaveLength(5);
    expect((await totals(owner, me.membershipId))?.total_xp).toBe(50);
  }, 60_000);

  it('the daily cap stops farming; capped completions are recorded with 0 and can never be awarded later', async () => {
    ok(await settings({ dailyCap: 25 }));
    const me = e.learners[2]!;
    for (const minute of [1, 2, 3, 4])
      await event(owner, {
        tenantId: A.tenantId,
        membershipId: me.membershipId,
        at: `2027-02-03T05:0${minute}:00Z`,
      });
    // a certificate is not under the cap
    await event(owner, {
      tenantId: A.tenantId,
      membershipId: me.membershipId,
      sourceType: 'certificate',
      at: '2027-02-03T05:09:00Z',
    });
    await award(t, new Date('2027-02-03T06:00:00Z'));
    expect((await ledger(owner, me.membershipId)).map((r) => r.points)).toEqual([
      10, 10, 5, 0, 500,
    ]);
    // a later run with a raised cap does not revisit them
    ok(await settings({ dailyCap: 300 }));
    await award(t, new Date('2027-02-03T07:00:00Z'));
    expect((await totals(owner, me.membershipId))?.total_xp).toBe(525);
  }, 60_000);

  it('a passed assessment counts only when the learner may see the result; a failed one never', async () => {
    const x = await exam(owner, t, A, admin, st, 2);
    const z = await quiz(
      x,
      [{ stem: 'XP quiz question', options: ['right', 'wrong'], correct: 0, points: 1 }],
      { settings: { resultsVisibility: 'manual' } },
    );
    await z.take(0, ['right']);
    await z.take(1, ['wrong']);
    await award(t);
    // handing in completes the item (whatever the mark): that is item XP. Nothing yet tells whether it was passed.
    const kinds = async (i: number) =>
      (await ledger(owner, x.learners[i]!.membershipId)).map((r) => [r.source_type, r.points]);
    expect(await kinds(0)).toEqual([['item', 10]]);
    ok(
      await x.instructor.client.post(
        `/offerings/${x.offeringId}/items/${z.item.id}/assessment/release`,
        {},
      ),
    );
    await award(t);
    expect(await ledger(owner, x.learners[0]!.membershipId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source_type: 'assessment', source_id: z.item.id, points: 50 }),
      ]),
    );
    expect(await kinds(0)).toHaveLength(2);
    expect(await kinds(1)).toEqual([['item', 10]]);
  }, 120_000);

  it('a program milestone and an issued certificate are awarded', async () => {
    const x = await exam(owner, t, A, admin, st, 1);
    const z = await quiz(
      x,
      [{ stem: 'Final question', options: ['right', 'wrong'], correct: 0, points: 1 }],
      { settings: { passingScore: 50 } },
    );
    const p = await programWithBatch(admin, x, { learners: [x.learners[0]!.membershipId] });
    const milestone = await textItem(x, 'Milestone reading');
    await owner.query('UPDATE lms.training_stages SET milestone_item_id = $1 WHERE id = $2', [
      milestone.id,
      p.stageId,
    ]);
    ok(
      await admin.patch(`/training-programs/${p.programId}`, {
        finalItemId: z.item.id,
        completionRules: { finalPassed: true },
        levelThresholds: [{ name: 'Gold', minPercent: 50 }],
      }),
    );
    ok(await complete(x, 0, milestone.id));
    await z.take(0, ['right']);
    ok(
      await admin.post(
        `/training-programs/${p.programId}/learners/${x.learners[0]!.membershipId}/certificate`,
        { requestKey: randomUUID() },
      ),
    );
    await award(t);
    const rows = await ledger(owner, x.learners[0]!.membershipId);
    // two items (the reading and the handed-in final), the stage's milestone, the passed final, the certificate
    expect(rows.map((r) => `${r.source_type}:${r.points}`).sort()).toEqual(
      ['assessment:50', 'certificate:500', 'item:10', 'item:10', 'milestone:100'].sort(),
    );
    expect((await rewards(x.learners[0]!.client)).totalXp).toBe(670);
  }, 120_000);

  it('the ledger is append-only for everyone, the owner included', async () => {
    await expect(owner.query('UPDATE lms.xp_ledger SET points = 100000')).rejects.toMatchObject({
      constraint: 'xp_ledger_immutable',
    });
    await expect(owner.query('DELETE FROM lms.xp_ledger')).rejects.toMatchObject({
      constraint: 'xp_ledger_immutable',
    });
  });

  it('the rebuild computes the same totals, streaks and badges from the ledger alone', async () => {
    const all = `SELECT membership_id, total_xp, items_completed, assessments_passed, milestones, certificates, streak_run,
                        longest_streak, last_active_day::text, last_bridge_day::text
                   FROM lms.learner_rewards WHERE tenant_id = $1 ORDER BY membership_id`;
    const held = `SELECT membership_id, badge_id FROM lms.learner_badges WHERE tenant_id = $1 ORDER BY 1, 2`;
    const before = (await owner.query(all, [A.tenantId])).rows;
    const badgesBefore = (await owner.query(held, [A.tenantId])).rows;
    expect(before.length).toBeGreaterThan(3);
    await owner.query(
      'UPDATE lms.learner_rewards SET total_xp = 999999, streak_run = 99, longest_streak = 99 WHERE tenant_id = $1',
      [A.tenantId],
    );
    await owner.query('DELETE FROM lms.learner_badges WHERE tenant_id = $1', [A.tenantId]);
    const client = new pg.Client({ connectionString: getTestDatabases().ownerUrl });
    await client.connect();
    try {
      const r = await rebuildRewards(client, 'xp-a', new Date('2027-06-01T00:00:00Z'));
      expect(r).toEqual({ colleges: 1, learners: before.length });
      expect(await rebuildRewards(client, 'xp-a', new Date('2027-06-02T00:00:00Z'))).toEqual(r);
    } finally {
      await client.end();
    }
    expect((await owner.query(all, [A.tenantId])).rows).toEqual(before);
    // badges with a number that today's rules still give: the 999999 above must not have awarded any
    expect((await owner.query(held, [A.tenantId])).rows).toEqual(badgesBefore);
  }, 60_000);
});

describe('streaks use the college-local day', () => {
  const today = async (membershipId: string, now: string): Promise<number> =>
    (
      await owner.query(
        `SELECT lms.streak_current(r.streak_run, r.last_active_day, r.last_bridge_day,
                                   lms.local_day($2::timestamptz, lms.tenant_tz(r.tenant_id))) AS n
           FROM lms.learner_rewards r WHERE r.membership_id = $1`,
        [membershipId, now],
      )
    ).rows[0].n;

  it('IST midnight (18:30 UTC) splits the days, whatever the session time zone is', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const m = e.learners[0]!.membershipId;
    // two minutes apart, two different days in India
    await event(owner, { tenantId: A.tenantId, membershipId: m, at: '2027-03-01T18:29:00Z' });
    await event(owner, { tenantId: A.tenantId, membershipId: m, at: '2027-03-01T18:31:00Z' });
    const c = await owner.connect();
    try {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        await c.query(`SET timezone = '${zone}'`);
        await c.query('SELECT lms.xp_award_run($1, $2)', [A.tenantId, '2027-03-01T19:00:00Z']);
      }
    } finally {
      await c.query('RESET timezone');
      c.release();
    }
    expect((await ledger(owner, m)).map((r) => r.day)).toEqual(['2027-03-01', '2027-03-02']);
    expect(await totals(owner, m)).toMatchObject({ streak_run: 2, longest_streak: 2 });
    // alive on the 2nd and 3rd; the 4th still (one missed day may be forgiven); gone on the 5th
    expect(await today(m, '2027-03-02T18:29:00Z')).toBe(2);
    expect(await today(m, '2027-03-03T18:29:00Z')).toBe(2);
    expect(await today(m, '2027-03-04T18:29:00Z')).toBe(2);
    expect(await today(m, '2027-03-04T18:31:00Z')).toBe(0);
  }, 60_000);

  it('forgives one missed day, not a second one within seven days, and never two in a row', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const m = e.learners[0]!.membershipId;
    const on = async (day: number) => {
      const at = `2027-04-${String(day).padStart(2, '0')}T06:00:00Z`;
      await event(owner, { tenantId: A.tenantId, membershipId: m, at });
      await award(t, new Date(at));
    };
    // 1, 2, (3 missed), 4, 5: one run of four active days
    for (const day of [1, 2, 4, 5]) await on(day);
    expect(await totals(owner, m)).toMatchObject({
      streak_run: 4,
      longest_streak: 4,
      last_bridge_day: '2027-04-04',
    });
    // (6 missed): too soon for a second forgiveness
    await on(7);
    expect(await totals(owner, m)).toMatchObject({ streak_run: 1, longest_streak: 4 });
    // two missed days in a row always end it
    await on(10);
    expect(await totals(owner, m)).toMatchObject({ streak_run: 1 });
    // long after, a single missed day is forgiven again
    for (const day of [20, 22]) await on(day);
    expect(await totals(owner, m)).toMatchObject({ streak_run: 2, longest_streak: 4 });
  }, 60_000);
});

describe('badges and rules are data', () => {
  it('an admin defines a badge; it is awarded once; an archived one is not awarded', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const m = e.learners[0]!.membershipId;
    const made = ok(
      await admin.post('/badges', {
        key: 'two-items',
        name: 'Two items',
        metric: 'items_completed',
        threshold: 2,
      }),
    );
    const archived = ok(
      await admin.post('/badges', {
        key: 'hidden',
        name: 'Hidden',
        metric: 'items_completed',
        threshold: 1,
      }),
    );
    ok(await admin.patch(`/badges/${archived.id}`, { archived: true }));
    expect(
      errorCode(
        await admin.post('/badges', {
          key: 'two-items',
          name: 'Again',
          metric: 'total_xp',
          threshold: 1,
        }),
      ),
    ).toBe('badge_key_taken');
    for (const hour of ['05', '06', '07']) {
      await event(owner, {
        tenantId: A.tenantId,
        membershipId: m,
        at: `2027-05-01T${hour}:00:00Z`,
      });
      await award(t, new Date(`2027-05-01T${hour}:30:00Z`));
    }
    const held = (
      await owner.query(
        `SELECT b.key, b.id, lb.awarded_at FROM lms.learner_badges lb JOIN lms.badges b ON b.id = lb.badge_id
          WHERE lb.membership_id = $1 ORDER BY b.key`,
        [m],
      )
    ).rows;
    expect(held.map((r) => r.key)).toEqual(['first-step', 'two-items']);
    expect(held.find((r) => r.id === made.id)?.awarded_at.toISOString()).toBe(
      '2027-05-01T06:30:00.000Z',
    );
    // audited, in the transaction of the change
    const audited = await owner.query(
      "SELECT action FROM lms.audit_log WHERE tenant_id = $1 AND target_type = 'badge' AND target_id = $2 ORDER BY action",
      [A.tenantId, archived.id],
    );
    expect(audited.rows.map((r) => r.action)).toEqual(['badge.create', 'badge.update']);
  }, 60_000);

  it('another college neither sees nor changes them', async () => {
    const mine = ok(await admin.get('/badges')).items[0];
    const theirs = ok(await adminB.get('/badges')).items;
    expect(theirs.map((b: { id: string }) => b.id)).not.toContain(mine.id);
    expect(errorCode(await adminB.patch(`/badges/${mine.id}`, { name: 'taken over' }))).toBe(
      'badge_not_found',
    );
    ok(await adminB.patch('/rewards/settings', { itemPoints: 1 }));
    expect(ok(await admin.get('/rewards/settings')).itemPoints).toBe(10);
    const stranger = await owner.query(
      'SELECT count(*)::int AS n FROM lms.xp_ledger WHERE tenant_id = $1',
      [B.tenantId],
    );
    expect(stranger.rows[0].n).toBe(0);
  });
});
