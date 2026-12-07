// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { errorCode, loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testAppPool, testOwnerPool } from './support';
import { programWithBatch, quiz } from './training-helpers';

// Step 15, part A.5: the administrator's view of a batch (monitor, summary, who is behind) and intervention notes (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ logLevel: 'error', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'ad-a');
  B = await createAuthFixture(owner, 'ad-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const picks = (right: number) =>
  Array.from({ length: 10 }, (_, i) => (i < right ? 'right' : 'wrong'));

/** Four learners: 9 of 10 (Gold, certified), 7 of 10 (eligible), 3 of 10 (not eligible), and one who never took the quiz (not evaluated). */
async function fixture() {
  const e: Exam = await exam(owner, t, A, admin, st, 4);
  const z = await quiz(
    e,
    Array.from({ length: 10 }, (_, i) => ({
      stem: `Q${i + 1}`,
      options: ['right', 'wrong'] as [string, string],
      correct: 0 as const,
      points: 1,
    })),
    { settings: { passingScore: 70 } },
  );
  const pg = await programWithBatch(admin, e, { learners: e.learners.map((l) => l.membershipId) });
  ok(
    await admin.patch(`/training-programs/${pg.programId}`, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: [
        { name: 'Bronze', minPercent: 60 },
        { name: 'Silver', minPercent: 75 },
        { name: 'Gold', minPercent: 90 },
      ],
    }),
  );
  for (const [i, s] of [9, 7, 3].entries()) await z.take(i, picks(s));
  for (const i of [0, 1, 2])
    ok(
      await admin.post(
        `/training-programs/${pg.programId}/learners/${e.learners[i]!.membershipId}/evaluate`,
      ),
    );
  ok(
    await admin.post(
      `/training-programs/${pg.programId}/learners/${e.learners[0]!.membershipId}/certificate`,
      { requestKey: randomUUID() },
    ),
  );
  return { e, pg };
}
const ids = (r: { items: { membershipId: string }[] }) => r.items.map((x) => x.membershipId);

describe('the batch monitor', () => {
  it('shows every learner with evaluation and certificate state, filters by status, and pages by keyset', async () => {
    const { e, pg } = await fixture();
    const m = e.learners.map((l) => l.membershipId);
    const all = ok(await admin.get(`/training-batches/${pg.batchId}/monitor`));
    expect(ids(all).sort()).toEqual([...m].sort());
    expect(ids(all)).toEqual([...ids(all)].sort());
    const row = (i: number) =>
      all.items.find((x: { membershipId: string }) => x.membershipId === m[i]);
    expect(row(0)).toMatchObject({
      evaluation: { eligible: true, level: 'Gold' },
      certificate: { status: 'issued' },
    });
    expect(row(1)).toMatchObject({ evaluation: { eligible: true }, certificate: null });
    expect(row(2)).toMatchObject({ evaluation: { eligible: false }, certificate: null });
    expect(row(3)).toMatchObject({ evaluation: null, certificate: null, behind: false, notes: 0 });
    expect(row(0).displayName).toBeTruthy();

    const by = async (status: string) =>
      ids(ok(await admin.get(`/training-batches/${pg.batchId}/monitor?status=${status}`)));
    expect(await by('certified')).toEqual([m[0]]);
    expect(await by('eligible')).toEqual([m[1]]);
    expect(await by('not_eligible')).toEqual([m[2]]);
    expect(await by('not_evaluated')).toEqual([m[3]]);
    expect(await by('awaiting_platform')).toEqual([]);

    const p1 = ok(await admin.get(`/training-batches/${pg.batchId}/monitor?limit=3`));
    expect(p1.items).toHaveLength(3);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = ok(
      await admin.get(`/training-batches/${pg.batchId}/monitor?limit=3&after=${p1.nextCursor}`),
    );
    expect([...ids(p1), ...ids(p2)]).toEqual(ids(all));
    expect(p2.nextCursor).toBeNull();
  });

  it('summarises the batch', async () => {
    const { pg } = await fixture();
    expect(ok(await admin.get(`/training-batches/${pg.batchId}/summary`))).toEqual({
      total: 4,
      notEvaluated: 1,
      eligibleToCertify: 1,
      notEligible: 1,
      awaitingPlatform: 0,
      certified: 1,
      behind: 0,
      byLevel: [{ level: 'Gold', count: 1 }],
    });
  });

  it('"behind" is the at-risk rule: the monitor and lms.atrisk_flags agree for every learner', async () => {
    const { e, pg } = await fixture();
    const put = async (i: number, completed: number, behind: number) => {
      const p = (
        await owner.query(
          'SELECT id FROM lms.course_participants WHERE tenant_id = $1 AND offering_id = $2 AND membership_id = $3',
          [A.tenantId, e.offeringId, e.learners[i]!.membershipId],
        )
      ).rows[0].id;
      await owner.query(
        `INSERT INTO lms.rollup_learner_offering (tenant_id, participant_id, offering_id, user_id, total_required, completed_required,
           behind_items, missed_deadlines, avg_score, scored_items, last_activity_at, enrolled_at, video_seconds, computed_at)
         VALUES ($1, $2, $3, $4, 4, $5, $6, 0, NULL, 0, now(), now(), 0, now())
         ON CONFLICT (tenant_id, participant_id) DO UPDATE SET completed_required = $5, behind_items = $6`,
        [A.tenantId, p, e.offeringId, e.learners[i]!.userId, completed, behind],
      );
    };
    await put(1, 2, 3);
    await put(2, 4, 0);
    const monitor = ok(await admin.get(`/training-batches/${pg.batchId}/monitor`));
    const flags = (
      await owner.query(
        'SELECT user_id, f_behind FROM lms.atrisk_flags($1, now()) WHERE offering_id = $2',
        [A.tenantId, e.offeringId],
      )
    ).rows;
    expect(flags.length).toBeGreaterThan(0);
    for (const f of flags) {
      const who = e.learners.findIndex((l) => l.userId === f.user_id);
      const r = monitor.items.find(
        (x: { membershipId: string }) => x.membershipId === e.learners[who]!.membershipId,
      );
      expect(r.behind, `learner ${who}`).toBe(f.f_behind);
    }
    expect(
      ids(ok(await admin.get(`/training-batches/${pg.batchId}/monitor?status=behind`))),
    ).toEqual([e.learners[1]!.membershipId]);
    const l1 = monitor.items.find(
      (x: { membershipId: string }) => x.membershipId === e.learners[1]!.membershipId,
    );
    expect(l1).toMatchObject({ completedRequired: 2, totalRequired: 4, learningPercent: 50 });
    expect(ok(await admin.get(`/training-batches/${pg.batchId}/summary`)).behind).toBe(1);
  });

  it('is closed to members and to another college', async () => {
    const { e, pg } = await fixture();
    expect(
      (await e.learners[0]!.client.get(`/training-batches/${pg.batchId}/monitor`)).statusCode,
    ).toBe(403);
    expect(
      (await e.instructor.client.get(`/training-batches/${pg.batchId}/summary`)).statusCode,
    ).toBe(403);
    const other = await adminB.get(`/training-batches/${pg.batchId}/monitor`);
    expect(other.statusCode).toBe(404);
    expect(errorCode(other)).toBe('batch_not_found');
  });
});

describe('intervention notes', () => {
  it('are added, listed newest first, counted in the monitor, and audited without their text', async () => {
    const { e, pg } = await fixture();
    const m = e.learners[2]!.membershipId;
    const url = `/training-programs/${pg.programId}/learners/${m}/interventions`;
    const secret = 'Called the guardian about Zorblax absences';
    const a = ok(await admin.post(url, { kind: 'call', note: secret, followUpOn: '2027-02-01' }));
    const b = ok(await admin.post(url, { kind: 'meeting', note: 'Agreed a catch-up plan' }));
    const list = ok(await admin.get(url));
    expect(list.items.map((x: { id: string }) => x.id)).toEqual([b.id, a.id]);
    expect(list.items[1]).toMatchObject({ kind: 'call', note: secret, followUpOn: '2027-02-01' });
    expect(list.items[0].authorName).toBeTruthy();
    const row = ok(await admin.get(`/training-batches/${pg.batchId}/monitor`)).items.find(
      (x: { membershipId: string }) => x.membershipId === m,
    );
    expect(row.notes).toBe(2);
    const audit = (
      await owner.query(
        `SELECT metadata::text AS m FROM lms.audit_log WHERE tenant_id = $1 AND action = 'learner.intervention'`,
        [A.tenantId],
      )
    ).rows;
    expect(audit.length).toBeGreaterThanOrEqual(2);
    for (const r of audit) expect(r.m).not.toContain('Zorblax');
    const paged = ok(await admin.get(`${url}?limit=1`));
    expect(paged.items).toHaveLength(1);
    expect(paged.nextCursor).toBeTruthy();
  });

  it('refuse a person who was never a learner of the program, empty text, members and other colleges', async () => {
    const { e, pg } = await fixture();
    const url = `/training-programs/${pg.programId}/learners/${e.instructor.membershipId}/interventions`;
    const r = await admin.post(url, { kind: 'call', note: 'x' });
    expect(r.statusCode).toBe(404);
    expect(errorCode(r)).toBe('batch_learner_not_found');
    const good = `/training-programs/${pg.programId}/learners/${e.learners[0]!.membershipId}/interventions`;
    expect((await admin.post(good, { kind: 'call', note: '' })).statusCode).toBe(400);
    expect((await admin.post(good, { kind: 'call', note: '   ' })).statusCode).toBe(400);
    expect((await admin.post(good, { kind: 'visit', note: 'x' })).statusCode).toBe(400);
    expect((await e.learners[0]!.client.post(good, { kind: 'call', note: 'x' })).statusCode).toBe(
      403,
    );
    expect((await e.learners[0]!.client.get(good)).statusCode).toBe(403);
    expect((await adminB.post(good, { kind: 'call', note: 'x' })).statusCode).toBe(404);
    const count = async () =>
      (
        await owner.query(
          'SELECT count(*)::int AS n FROM lms.learner_interventions WHERE tenant_id = $1 AND program_id = $2',
          [A.tenantId, pg.programId],
        )
      ).rows[0].n;
    expect(await count()).toBe(0);
  });

  it('cannot be changed or deleted by the application role', async () => {
    const { e, pg } = await fixture();
    ok(
      await admin.post(
        `/training-programs/${pg.programId}/learners/${e.learners[0]!.membershipId}/interventions`,
        { kind: 'other', note: 'keep me' },
      ),
    );
    const app = testAppPool();
    try {
      const c = await app.connect();
      try {
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
        await expect(c.query(`UPDATE lms.learner_interventions SET note = 'x'`)).rejects.toThrow(
          /permission denied/,
        );
        await c.query('ROLLBACK');
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
        await expect(c.query('DELETE FROM lms.learner_interventions')).rejects.toThrow(
          /permission denied/,
        );
        await c.query('ROLLBACK');
      } finally {
        c.release();
      }
    } finally {
      await app.end();
    }
  });
});
