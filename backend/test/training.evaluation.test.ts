// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import {
  doc,
  errorCode,
  type Json,
  loginAs,
  ok,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { blocked, hold } from './mfa-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// Step 15, part A.3: the completion evaluator at its boundaries (exact: n x 100 >= min x d), snapshots, re-runs, races (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let skills: Record<string, Json>;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ logLevel: 'error', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'ev-a');
  B = await createAuthFixture(owner, 'ev-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  skills = await defaultSkills(admin);
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const evalOf = (programId: string, membershipId: string, now = '2027-02-01T10:00:00Z') =>
  t.app.modules.programs.service.evaluate(
    // the service wants a context; an administrator's
    {
      userId: A.adminUserId,
      tenantId: A.tenantId,
      role: 'institution_admin',
      isPlatformAdmin: false,
      sessionId: 'test',
      email: A.adminEmail,
      displayName: 'Admin',
      ip: null,
      userAgent: null,
    },
    programId,
    membershipId,
    new Date(now),
  );
const post = async (programId: string, membershipId: string) =>
  ok(await admin.post(`/training-programs/${programId}/learners/${membershipId}/evaluate`));
const rule = (r: Json, name: string, item?: string): Json =>
  (r.rules as Json[]).find((x) => x.rule === name && (item === undefined || x.itemId === item))!;
const patchProgram = async (programId: string, body: Json) =>
  ok(await admin.patch(`/training-programs/${programId}`, body));
const THRESHOLDS = [
  { name: 'Bronze', minPercent: 60 },
  { name: 'Silver', minPercent: 75 },
  { name: 'Gold', minPercent: 90 },
];
const tenQuiz = (prefix: string) =>
  Array.from({ length: 10 }, (_, i) => ({
    stem: `${prefix} question ${i + 1}`,
    options: ['right', 'wrong'] as [string, string],
    correct: 0 as const,
    points: 1,
  }));
/** picks so that exactly `right` of the 10 questions are answered correctly */
const picks = (right: number) =>
  Array.from({ length: 10 }, (_, i) => (i < right ? 'right' : 'wrong'));

describe('learning completion: 85 percent of the required items', () => {
  it('17 of 20 passes (exactly 85), 16 of 20 does not', async () => {
    const e = await exam(owner, t, A, admin, st, 2);
    const items: Json[] = [];
    for (let i = 0; i < 20; i++)
      items.push(
        ok(
          await e.instructor.client.post(`/offerings/${e.offeringId}/modules/${e.moduleId}/items`, {
            kind: 'text',
            title: `Reading ${i + 1}`,
            body: doc('x'),
            published: true,
          }),
        ),
      );
    const pg = await programWithBatch(admin, e, {
      learners: e.learners.map((l) => l.membershipId),
    });
    await patchProgram(pg.programId, { completionRules: { minLearningPercent: 85 } });
    const done = async (who: number, n: number) => {
      for (let i = 0; i < n; i++)
        ok(
          await e.learners[who]!.client.post(
            `/offerings/${e.offeringId}/items/${items[i]!.id}/progress/complete`,
          ),
        );
    };
    await done(0, 17);
    await done(1, 16);
    const r17 = await post(pg.programId, e.learners[0]!.membershipId);
    const r16 = await post(pg.programId, e.learners[1]!.membershipId);
    expect(rule(r17, 'learning_completion')).toMatchObject({
      passed: true,
      actual: { completed: 17, total: 20 },
      required: 85,
      reason: 'met',
    });
    expect(rule(r16, 'learning_completion')).toMatchObject({
      passed: false,
      actual: { completed: 16, total: 20 },
      reason: '16 of 20 required items completed',
    });
    // no score exists yet, so the level rule keeps both from being eligible, and says why
    expect(rule(r17, 'level')).toMatchObject({ passed: false, reason: 'no score yet' });
    expect(r17.eligible).toBe(false);
    // one more item flips 16 to 17
    await done(1, 17);
    expect(
      rule(await post(pg.programId, e.learners[1]!.membershipId), 'learning_completion').passed,
    ).toBe(true);
  });
});

describe('mandatory and final assessments, levels', () => {
  it('a mandatory assessment with a passing score of 70: 7 of 10 passes, 6 of 10 fails', async () => {
    const e = await exam(owner, t, A, admin, st, 2);
    const z = await quiz(e, tenQuiz('M'), { settings: { passingScore: 70 } });
    const pg = await programWithBatch(admin, e, {
      learners: e.learners.map((l) => l.membershipId),
    });
    await patchProgram(pg.programId, { completionRules: { mandatoryItemIds: [z.item.id] } });
    await z.take(0, picks(7));
    await z.take(1, picks(6));
    const a = rule(
      await post(pg.programId, e.learners[0]!.membershipId),
      'mandatory_assessment',
      z.item.id,
    );
    const b = rule(
      await post(pg.programId, e.learners[1]!.membershipId),
      'mandatory_assessment',
      z.item.id,
    );
    expect(a).toMatchObject({ passed: true, actual: { score: 7, max: 10 }, reason: 'passed' });
    expect(b).toMatchObject({
      passed: false,
      actual: { score: 6, max: 10 },
      reason: 'below the passing score',
    });
  });

  it('the final assessment: passed at 70, a minimum of 80, levels Bronze 60 / Silver 75 / Gold 90 (each line is exact)', async () => {
    const e = await exam(owner, t, A, admin, st, 6);
    const z = await quiz(e, tenQuiz('F'), { settings: { passingScore: 70 } });
    const pg = await programWithBatch(admin, e, {
      learners: e.learners.map((l) => l.membershipId),
    });
    await patchProgram(pg.programId, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true, minFinalPercent: 80 },
      levelThresholds: THRESHOLDS,
    });
    const scores = [9, 8, 7, 6, 5, 10];
    for (const [i, s] of scores.entries()) await z.take(i, picks(s));
    const out: Json[] = [];
    for (const l of e.learners) out.push(await post(pg.programId, l.membershipId));
    // 9 -> Gold (90 exactly), 8 -> Silver, 7 (passes 70, misses 80, below 75) -> Bronze but not eligible, 6 -> Bronze (60 exactly), 5 -> no level, 10 -> Gold
    expect(out.map((r) => [r.level, r.eligible])).toEqual([
      ['Gold', true],
      ['Silver', true],
      ['Bronze', false],
      ['Bronze', false],
      [null, false],
      ['Gold', true],
    ]);
    expect(rule(out[2]!, 'minimum_final_score')).toMatchObject({
      passed: false,
      actual: { percent: 70 },
      reason: 'below the minimum',
    });
    expect(rule(out[1]!, 'minimum_final_score')).toMatchObject({
      passed: true,
      actual: { percent: 80 },
      reason: 'met',
    });
    expect(rule(out[3]!, 'final_passed')).toMatchObject({
      passed: false,
      reason: 'below the passing score',
    });
    expect(rule(out[4]!, 'level')).toMatchObject({
      passed: false,
      reason: 'below the lowest level',
    });
    expect(out[0]!.overall).toMatchObject({ num: '9', den: '10', percent: 90 });
  });

  it('a skill minimum of 60: 3 of 5 passes, 2 of 5 fails; no evidence is "no evidence yet", not a pass', async () => {
    const e = await exam(owner, t, A, admin, st, 3);
    const z = await quiz(
      e,
      Array.from({ length: 5 }, (_, i) => ({
        stem: `S question ${i + 1}`,
        options: ['right', 'wrong'] as [string, string],
        correct: 0 as const,
        points: 1,
      })),
    );
    for (const qq of z.questions)
      ok(
        await admin.put('/skill-tags', {
          targetKind: 'question',
          targetId: qq.id,
          tags: [{ skillId: skills.communication!.id, weight: 1 }],
        }),
      );
    const pg = await programWithBatch(admin, e, {
      learners: e.learners.map((l) => l.membershipId),
      skills: [
        {
          skillId: skills.communication!.id,
          minPercent: 60,
          levels: [{ name: 'Base', minPercent: 0 }],
        },
      ],
    });
    await z.take(0, ['right', 'right', 'right', 'wrong', 'wrong']);
    await z.take(1, ['right', 'right', 'wrong', 'wrong', 'wrong']);
    const a = rule(await post(pg.programId, e.learners[0]!.membershipId), 'skill_proficiency');
    const b = rule(await post(pg.programId, e.learners[1]!.membershipId), 'skill_proficiency');
    const c = rule(await post(pg.programId, e.learners[2]!.membershipId), 'skill_proficiency');
    expect(a).toMatchObject({
      skill: 'communication',
      passed: true,
      actual: { percent: 60 },
      reason: 'met',
    });
    expect(b).toMatchObject({
      passed: false,
      actual: { percent: 40 },
      reason: 'below the minimum',
    });
    expect(c).toMatchObject({ passed: false, reason: 'no evidence yet' });
  });

  it('a program with no completion rules is never eligible, and says so', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const pg = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] });
    const r = await post(pg.programId, e.learners[0]!.membershipId);
    expect(r.eligible).toBe(false);
    expect(rule(r, 'rules_configured')).toMatchObject({
      passed: false,
      reason: 'no completion rules are set for this program',
    });
  });
});

describe('snapshots, re-runs and the history', () => {
  it('a re-run on unchanged data writes nothing; a change writes one new snapshot; the history is newest first', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const z = await quiz(e, tenQuiz('H'), { settings: { passingScore: 50 } });
    const pg = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] });
    await patchProgram(pg.programId, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: THRESHOLDS,
    });
    const m = e.learners[0]!.membershipId;
    const count = async () =>
      (
        await owner.query(
          'SELECT count(*)::int AS n FROM lms.program_evaluations WHERE tenant_id = $1 AND program_id = $2 AND membership_id = $3',
          [A.tenantId, pg.programId, m],
        )
      ).rows[0].n;
    expect((await evalOf(pg.programId, m)).unchanged).toBe(false);
    expect(await count()).toBe(1);
    // same data, other instants: nothing new
    expect((await evalOf(pg.programId, m, '2027-02-01T10:00:00Z')).unchanged).toBe(true);
    expect((await evalOf(pg.programId, m, '2027-06-01T10:00:00Z')).unchanged).toBe(true);
    expect(await count()).toBe(1);
    await z.take(0, picks(6));
    const second = await evalOf(pg.programId, m, '2027-03-01T10:00:00Z');
    expect(second.unchanged).toBe(false);
    expect(second.level).toBe('Bronze');
    expect(await count()).toBe(2);
    // the latest and the history
    const latest = ok(
      await admin.get(`/training-programs/${pg.programId}/learners/${m}/evaluation`),
    );
    expect(latest.evaluationId).toBe(second.evaluationId);
    const hist = ok(
      await admin.get(`/training-programs/${pg.programId}/learners/${m}/evaluations`, {
        query: 'limit=1',
      }),
    );
    expect(hist.items.map((x: Json) => x.evaluationId)).toEqual([second.evaluationId]);
    const next = ok(
      await admin.get(`/training-programs/${pg.programId}/learners/${m}/evaluations`, {
        query: `limit=1&after=${hist.nextCursor}`,
      }),
    );
    expect(next.items).toHaveLength(1);
    expect(next.nextCursor).toBeNull();
    // append-only for everyone, the owner too
    await expect(
      owner.query('UPDATE lms.program_evaluations SET eligible = true WHERE tenant_id = $1', [
        A.tenantId,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      owner.query('DELETE FROM lms.program_evaluations WHERE tenant_id = $1', [A.tenantId]),
    ).rejects.toThrow(/append-only/);
  });

  it('the batch evaluation is a job: queued once, audited, idempotent, and writes only what changed', async () => {
    const e = await exam(owner, t, A, admin, st, 3);
    const z = await quiz(e, tenQuiz('J'), { settings: { passingScore: 50 } });
    const pg = await programWithBatch(admin, e, {
      learners: e.learners.map((l) => l.membershipId),
    });
    await patchProgram(pg.programId, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: THRESHOLDS,
    });
    await z.take(0, picks(9));
    const res = await admin.post(`/training-batches/${pg.batchId}/evaluate`);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ queued: true });
    expect((await admin.post(`/training-batches/${pg.batchId}/evaluate`)).statusCode).toBe(202);
    const jobs = (
      await owner.query(
        `SELECT count(*)::int AS n FROM lms.jobs WHERE tenant_id = $1 AND queue = 'programs.evaluate_batch' AND payload ->> 'batchId' = $2`,
        [A.tenantId, pg.batchId],
      )
    ).rows[0].n;
    expect(jobs).toBe(1); // the singleton key
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'batch.evaluate' AND target_id = $2`,
          [A.tenantId, pg.batchId],
        )
      ).rows[0].n,
    ).toBe(2);
    const first = await t.app.modules.programs.service.evaluateBatch(A.tenantId, pg.batchId, {
      chunk: 2,
      now: new Date('2027-02-01T10:00:00Z'),
    });
    expect(first).toEqual({ evaluated: 3, changed: 3 });
    const again = await t.app.modules.programs.service.evaluateBatch(A.tenantId, pg.batchId, {
      chunk: 2,
      now: new Date('2027-02-02T10:00:00Z'),
    });
    expect(again).toEqual({ evaluated: 3, changed: 0 });
  });
});

describe('who can be evaluated, and who may ask', () => {
  it('a person who is not in a batch, a removed member and another college are refused with the right code', async () => {
    const e = await exam(owner, t, A, admin, st, 2);
    const pg = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] });
    const url = (m: string) => `/training-programs/${pg.programId}/learners/${m}/evaluate`;
    expect(errorCode(await admin.post(url(e.learners[1]!.membershipId)))).toBe(
      'learner_not_enrolled',
    );
    // a learner removed from the batch is "not enrolled"; a suspended member is "not active"
    ok(
      await admin.delete(`/training-batches/${pg.batchId}/learners/${e.learners[0]!.membershipId}`),
    );
    expect(errorCode(await admin.post(url(e.learners[0]!.membershipId)))).toBe(
      'learner_not_enrolled',
    );
    ok(
      await admin.post(`/training-batches/${pg.batchId}/learners`, {
        membershipIds: [e.learners[0]!.membershipId],
      }),
    );
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'suspended' WHERE id = $1`, [
      e.learners[0]!.membershipId,
    ]);
    expect(errorCode(await admin.post(url(e.learners[0]!.membershipId)))).toBe(
      'learner_not_active',
    );
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'removed' WHERE id = $1`, [
      e.learners[0]!.membershipId,
    ]);
    expect(errorCode(await admin.post(url(e.learners[0]!.membershipId)))).toBe(
      'learner_not_active',
    );
    expect((await adminB.post(url(e.learners[0]!.membershipId))).statusCode).toBe(404);
    expect(
      (await adminB.get(`${url(e.learners[0]!.membershipId).replace('/evaluate', '/evaluation')}`))
        .statusCode,
    ).toBe(404);
    const m = await person(owner, t, A, 'Plain');
    expect((await m.client.post(url(e.learners[0]!.membershipId))).statusCode).toBe(403);
    expect((await e.instructor.client.post(url(e.learners[0]!.membershipId))).statusCode).toBe(403);
    expect(
      (await e.instructor.client.get(`/training-batches/${pg.batchId}/skills`)).statusCode,
    ).toBe(403);
  });
});

describe('races', () => {
  it('two evaluations of one learner at the same moment write ONE snapshot (the second waits for the lock and finds it)', async () => {
    const e = await exam(owner, t, A, admin, st, 1);
    const z = await quiz(e, tenQuiz('R'), { settings: { passingScore: 50 } });
    const pg = await programWithBatch(admin, e, { learners: [e.learners[0]!.membershipId] });
    await patchProgram(pg.programId, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: THRESHOLDS,
    });
    await z.take(0, picks(8));
    const m = e.learners[0]!.membershipId;
    const h = await hold(owner);
    await h.q(
      `SELECT pg_advisory_xact_lock(hashtextextended('program.evaluate:' || $1::text || $2::text || $3::text, 0))`,
      [A.tenantId, pg.programId, m],
    );
    const a = admin.post(`/training-programs/${pg.programId}/learners/${m}/evaluate`);
    const b = admin.post(`/training-programs/${pg.programId}/learners/${m}/evaluate`);
    await blocked(owner, '%program_evaluate%', 2);
    await h.commit();
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    expect([ra.json().unchanged, rb.json().unchanged].sort()).toEqual([false, true]);
    expect(ra.json().evaluationId).toBe(rb.json().evaluationId);
    expect(
      (
        await owner.query(
          'SELECT count(*)::int AS n FROM lms.program_evaluations WHERE tenant_id = $1 AND membership_id = $2',
          [A.tenantId, m],
        )
      ).rows[0].n,
    ).toBe(1);
  });
});
