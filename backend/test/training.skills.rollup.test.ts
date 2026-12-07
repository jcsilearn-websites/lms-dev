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
  learnerOption,
  posOf,
  q,
  readAttempt,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import type { TestClient } from './client';
import { type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// Step 15, part A.2: skill scoring is EXACT (num / den as fractions, one rounding for display), the rollup job is idempotent and its
// dirty queue is drained in batches, and the reports read only stored numbers (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;
let skills: Record<string, Json>;
let program: { programId: string; batchId: string };

/** The hand-computed reference (BigInt fractions, no division until the single display rounding). */
const frac = (n: bigint, d: bigint) => ({ n, d });
const percent = (f: { n: bigint; d: bigint }): number => {
  // half up to one decimal: floor((n * 1000 + d/2... ) exact with integers
  const scaled = f.n * 1000n; // percent x 10 = n/d x 1000
  const q = scaled / f.d;
  const r = scaled % f.d;
  return Number(q + (2n * r >= f.d ? 1n : 0n)) / 10;
};

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ logLevel: 'warn', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'sr-a');
  B = await createAuthFixture(owner, 'sr-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 3);
  skills = await defaultSkills(admin);
  program = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
    skills: [
      { skillId: skills.communication!.id, minPercent: 60, levels: levels() },
      { skillId: skills.logical_reasoning!.id, minPercent: 50, levels: levels() },
    ],
  });
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

function levels(): Json[] {
  return [
    { name: 'Beginner', minPercent: 0 },
    { name: 'Intermediate', minPercent: 50 },
    { name: 'Proficient', minPercent: 75 },
  ];
}
const tag = (targetId: string, tags: Json[]) =>
  admin.put('/skill-tags', { targetKind: 'question', targetId, tags });
const refresh = (now?: Date) => t.app.modules.skills.service.refreshTenant(A.tenantId, now);
const learnerReport = async (i: number) =>
  ok(
    await admin.get(
      `/training-programs/${program.programId}/learners/${e.learners[i]!.membershipId}/skills`,
    ),
  );
const byKey = (r: Json) => Object.fromEntries((r.skills as Json[]).map((s) => [s.key, s]));

describe('exact scoring against hand-computed values', () => {
  it('Q1 (3 pts) comm x2 + logic x1, Q2 (2 pts) comm x3, Q3 (4 pts) logic x1', async () => {
    const z = await quiz(e, [
      { stem: 'Q1 stem', options: ['right', 'wrong'], correct: 0, points: 3 },
      { stem: 'Q2 stem', options: ['right', 'wrong'], correct: 0, points: 2 },
      { stem: 'Q3 stem', options: ['right', 'wrong'], correct: 0, points: 4 },
    ]);
    const [q1, q2, q3] = z.questions;
    for (const [qq, tags] of [
      [
        q1,
        [
          { skillId: skills.communication!.id, weight: 2 },
          { skillId: skills.logical_reasoning!.id, weight: 1 },
        ],
      ],
      [q2, [{ skillId: skills.communication!.id, weight: 3 }]],
      [q3, [{ skillId: skills.logical_reasoning!.id, weight: 1 }]],
    ] as const)
      expect((await tag(qq!.id, tags as unknown as Json[])).statusCode).toBe(200);

    await z.take(0, ['right', 'right', 'right']);
    await z.take(1, ['right', 'wrong', 'wrong']);
    await z.take(2, [null, null, null]);

    // nothing is read before the job ran: reads never recompute
    const before = await learnerReport(0);
    expect(byKey(before).communication).toMatchObject({
      num: '0',
      den: '0',
      percent: null,
      evidence: 0,
    });

    await refresh();

    // learner 1: everything right. comm 2*3 + 3*2 = 12 / 12, logic 1*3 + 1*4 = 7 / 7
    const l1 = byKey(await learnerReport(0));
    expect(l1.communication).toMatchObject({
      num: '12',
      den: '12',
      percent: 100,
      level: 'Proficient',
      belowMinimum: false,
    });
    expect(l1.logical_reasoning).toMatchObject({ num: '7', den: '7', percent: 100 });
    // learner 2: Q1 only. comm 6 / 12 = 50 % (exactly the Intermediate line), logic 3 / 7 = 42.857 -> 42.9
    const l2 = byKey(await learnerReport(1));
    expect(l2.communication).toMatchObject({
      num: '6',
      den: '12',
      percent: 50,
      level: 'Intermediate',
      belowMinimum: true,
    });
    expect(l2.logical_reasoning).toMatchObject({
      num: '3',
      den: '7',
      percent: percent(frac(3n, 7n)),
      level: 'Beginner',
      belowMinimum: true,
    });
    expect(percent(frac(3n, 7n))).toBe(42.9);
    // learner 3 answered nothing: evidence of zero marks, not "no evidence"
    const l3 = byKey(await learnerReport(2));
    expect(l3.communication).toMatchObject({ num: '0', den: '12', percent: 0, level: 'Beginner' });

    // the batch: pooled fractions, never an average of rounded percentages. comm 18/36 = 50.0, logic 10/21 = 47.6
    const b = ok(await admin.get(`/training-batches/${program.batchId}/skills`));
    const sk = Object.fromEntries((b.skills as Json[]).map((s) => [s.key, s]));
    expect(sk.communication).toMatchObject({
      percent: 50,
      learnersWithEvidence: 3,
      belowMinimum: 2,
    });
    expect(sk.logical_reasoning).toMatchObject({
      percent: percent(frac(10n, 21n)),
      belowMinimum: 2,
    });
    expect(percent(frac(10n, 21n))).toBe(47.6);
    expect(b.learners).toBe(3);

    // weak skills: learners 2 and 3, in membership order, with the skills below the minimum
    const weak = ok(await admin.get(`/training-batches/${program.batchId}/weak-skills`));
    expect(weak.items.map((x: Json) => x.membershipId).sort()).toEqual(
      [e.learners[1]!.membershipId, e.learners[2]!.membershipId].sort(),
    );
    const w2 = weak.items.find((x: Json) => x.membershipId === e.learners[1]!.membershipId);
    expect(w2.weak.map((x: Json) => [x.key, x.percent])).toEqual([
      ['communication', 50],
      ['logical_reasoning', 42.9],
    ]);
    expect(weak.asOf).not.toBeNull();
    // keyset: one at a time covers the same two learners
    const p1 = ok(
      await admin.get(`/training-batches/${program.batchId}/weak-skills`, { query: 'limit=1' }),
    );
    expect(p1.items).toHaveLength(1);
    const p2 = ok(
      await admin.get(`/training-batches/${program.batchId}/weak-skills`, {
        query: `limit=1&after=${p1.nextCursor}`,
      }),
    );
    expect(p2.items).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
    expect(p2.items[0].membershipId).not.toBe(p1.items[0].membershipId);
  });

  it('an unreleased result is not evidence', async () => {
    const z = await quiz(
      e,
      [{ stem: 'Hidden stem', options: ['right', 'wrong'], correct: 0, points: 1 }],
      { settings: { resultsVisibility: 'manual' } },
    );
    await tag(z.questions[0]!.id, [{ skillId: skills.workplace_skills!.id, weight: 1 }]);
    await ok(
      await admin.put(`/training-programs/${program.programId}/skills`, {
        skills: [
          { skillId: skills.communication!.id, minPercent: 60, levels: levels() },
          { skillId: skills.logical_reasoning!.id, minPercent: 50, levels: levels() },
          { skillId: skills.workplace_skills!.id, levels: levels() },
        ],
      }),
    );
    await z.take(0, ['right']);
    await refresh();
    expect(byKey(await learnerReport(0)).workplace_skills).toMatchObject({
      den: '0',
      percent: null,
    });
    // release it: the next refresh counts it
    ok(
      await e.instructor.client.post(
        `/offerings/${e.offeringId}/items/${z.item.id}/assessment/release`,
        {},
      ),
    );
    await refresh();
    expect(byKey(await learnerReport(0)).workplace_skills).toMatchObject({
      num: '1',
      den: '1',
      percent: 100,
    });
  });
});

describe('the rollup job', () => {
  it('is idempotent: a second run changes nothing and an unchanged learner is not touched', async () => {
    await refresh();
    const snap = async () =>
      (
        await owner.query(
          'SELECT membership_id, skill_id, num::text, den::text, evidence FROM lms.learner_skill_scores WHERE tenant_id = $1 ORDER BY 1, 2',
          [A.tenantId],
        )
      ).rows;
    const first = await snap();
    await refresh();
    await refresh();
    expect(await snap()).toEqual(first);
    expect(first.length).toBeGreaterThan(0);
  });

  it('drains the dirty queue in bounded batches and clears only what it claimed', async () => {
    await refresh();
    for (const l of e.learners)
      await owner.query(
        'INSERT INTO lms.skill_dirty (tenant_id, membership_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [A.tenantId, l.membershipId],
      );
    const left = await owner.query('SELECT lms.skill_rollup_run($1, now(), 2) AS n', [A.tenantId]);
    expect(left.rows[0].n).toBe(1);
    const left2 = await owner.query('SELECT lms.skill_rollup_run($1, now(), 2) AS n', [A.tenantId]);
    expect(left2.rows[0].n).toBe(0);
    // the worker handler runs the same drain and reports its work
    const r = await t.app.modules.skills.service.refreshRollups();
    expect(r.remaining).toBe(0);
  });

  it('a change of tags marks the learners and the next run picks it up', async () => {
    await refresh();
    const rows = (
      await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
        A.tenantId,
      ])
    ).rows[0];
    expect(rows.n).toBe(0);
    const question = (
      await owner.query(
        `SELECT target_id FROM lms.skill_tags WHERE tenant_id = $1 AND target_kind = 'question' LIMIT 1`,
        [A.tenantId],
      )
    ).rows[0].target_id;
    ok(await tag(question, []));
    expect(
      (
        await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
          A.tenantId,
        ])
      ).rows[0].n,
    ).toBe(3);
    await refresh();
    expect(
      (
        await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
          A.tenantId,
        ])
      ).rows[0].n,
    ).toBe(0);
  });

  it('the daily pass marks every active batch learner once per college-local day', async () => {
    const day1 = new Date('2027-03-10T10:00:00Z');
    await refresh(day1);
    await owner.query('DELETE FROM lms.skill_dirty WHERE tenant_id = $1', [A.tenantId]);
    // same local day: nothing is marked
    await owner.query('SELECT lms.skill_rollup_run($1, $2::timestamptz, 0)', [
      A.tenantId,
      new Date('2027-03-10T12:00:00Z'),
    ]);
    expect(
      (
        await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
          A.tenantId,
        ])
      ).rows[0].n,
    ).toBe(0);
    // 18:29 UTC is still 23:59 IST of the 10th; 18:31 UTC is the 11th
    await owner.query('SELECT lms.skill_rollup_run($1, $2::timestamptz, 0)', [
      A.tenantId,
      new Date('2027-03-10T18:29:00Z'),
    ]);
    expect(
      (
        await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
          A.tenantId,
        ])
      ).rows[0].n,
    ).toBe(0);
    await owner.query('SELECT lms.skill_rollup_run($1, $2::timestamptz, 0)', [
      A.tenantId,
      new Date('2027-03-10T18:31:00Z'),
    ]);
    expect(
      (
        await owner.query('SELECT count(*)::int AS n FROM lms.skill_dirty WHERE tenant_id = $1', [
          A.tenantId,
        ])
      ).rows[0].n,
    ).toBe(3);
  });
});

describe('the reports', () => {
  it('are for training.read only, 404 across colleges, and another college sees nothing', async () => {
    const m = await loginAs(t, A.host, A.memberEmail);
    for (const url of [
      `/training-batches/${program.batchId}/skills`,
      `/training-batches/${program.batchId}/weak-skills`,
      `/training-programs/${program.programId}/learners/${e.learners[0]!.membershipId}/skills`,
    ]) {
      expect((await m.get(url)).statusCode, url).toBe(403);
      expect((await adminB.get(url)).statusCode, url).toBe(404);
    }
  });
});

describe('the exact fraction of a question, never its rounded mark', () => {
  it('three questions with 1 of 3 parts are 33.3 % (the marks say 33.0), one with 2 of 3 is below a minimum of 67', async () => {
    const [thirds, twoThirds] = Object.entries(skills)
      .filter(([k]) => !['communication', 'logical_reasoning', 'workplace_skills'].includes(k))
      .map(([, v]) => v);
    ok(
      await admin.put(`/training-programs/${program.programId}/skills`, {
        skills: [
          { skillId: skills.communication!.id, minPercent: 60, levels: levels() },
          { skillId: skills.logical_reasoning!.id, minPercent: 50, levels: levels() },
          { skillId: thirds!.id, levels: levels() },
          { skillId: twoThirds!.id, minPercent: 67, levels: levels() },
        ],
      }),
    );
    const stems = ['Part A', 'Part B', 'Part C', 'Part D'];
    const qs: Json[] = [];
    for (const stem of stems)
      qs.push(
        await addQuestion(
          e.instructor.client,
          e.courseId,
          q.multi(stem, ['one', 'two', 'three', 'four'], [0, 1, 2], { partialCredit: true }),
        ),
      );
    for (const [i, qq] of qs.entries())
      expect(
        (await tag(qq.id, [{ skillId: (i < 3 ? thirds! : twoThirds!).id, weight: 1 }])).statusCode,
      ).toBe(200);
    const item = await addAssessment(e, {
      settings: { resultsVisibility: 'immediate' },
      slots: qs.map((x) => fixed(x.id, 1)),
    });
    const l = e.learners[0]!;
    const s = await startAttempt(e, l, item.id);
    const a = await readAttempt(e, l, s.attemptId);
    const picks = [['one'], ['one'], ['one'], ['one', 'two']];
    ok(
      await save(
        e,
        l,
        s.attemptId,
        stems.map((stem, i) => ({
          position: posOf(a, stem),
          answer: { o: picks[i]!.map((label) => learnerOption(a, stem, label)) },
          rev: 1,
          at: Date.now(),
        })),
      ),
    );
    ok(await submit(e, l, s.attemptId));

    // the marks themselves stay as they were: rounded once, per question
    const marks = await owner.query(
      'SELECT score::text AS score FROM lms.attempt_questions WHERE attempt_id = $1 ORDER BY score',
      [s.attemptId],
    );
    expect(marks.rows.map((r) => Number(r.score))).toEqual([0.33, 0.33, 0.33, 0.67]);

    await refresh();
    const r = byKey(await learnerReport(0));
    // 1/3 + 1/3 + 1/3 of 3 points is exactly 1: the stored number is a whole one, not 0.99
    expect(r[thirds!.key]).toMatchObject({ num: '1', den: '3', percent: percent(frac(1n, 3n)) });
    expect(percent(frac(1n, 3n))).toBe(33.3);
    expect(r[twoThirds!.key]).toMatchObject({
      num: '0.6667',
      den: '1',
      percent: percent(frac(2n, 3n)),
      belowMinimum: true,
    });
    expect(percent(frac(2n, 3n))).toBe(66.7);
  });
});
