// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { type Json, loginAs, ok, structure } from './courses-helpers';
import { award, complete, event, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// The learner's own view of a training program (what the screens read): the programs they are in, every item with its progress and
// with what holds it closed, the placement test, their skill scores, and the streak days the grace rule forgave.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let e: Exam;
let p: { programId: string; batchId: string; stageId: string };
let intro: Json;
let next: Json;
let later: Json;
let scored: Json;
let test: Awaited<ReturnType<typeof quiz>>;

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'tme-a');
  B = await createAuthFixture(owner, 'tme-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  e = await exam(owner, t, A, admin, await structure(admin), 2);
  const skills = await defaultSkills(admin);
  test = await quiz(e, [{ stem: 'One', options: ['right', 'wrong'], correct: 0, points: 1 }]);
  ok(
    await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: test.questions[0]!.id,
      tags: [{ skillId: skills.communication!.id, weight: 1 }],
    }),
  );
  intro = await textItem(e, 'Intro');
  next = await textItem(e, 'Next step');
  later = await textItem(e, 'Much later');
  scored = await textItem(e, 'For those who pass');
  const rule = async (body: Json) =>
    ok(await e.instructor.client.post(`/offerings/${e.offeringId}/unlock-rules`, body));
  await rule({
    targetKind: 'item',
    targetId: next.id,
    ruleKind: 'after_complete',
    refItemId: intro.id,
  });
  await rule({
    targetKind: 'item',
    targetId: later.id,
    ruleKind: 'date',
    unlockAt: '2090-06-01T09:00:00.000Z',
  });
  await rule({
    targetKind: 'item',
    targetId: scored.id,
    ruleKind: 'min_score',
    refItemId: test.item.id,
    minPercent: 70,
  });
  p = await programWithBatch(admin, e, {
    learners: [e.learners[0]!.membershipId],
    skills: [{ skillId: skills.communication!.id, levels: [{ name: 'Beginner', minPercent: 0 }] }],
  });
  ok(await admin.put(`/training-programs/${p.programId}/placement`, { itemId: test.item.id }));
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

const detail = async () => ok(await e.learners[0]!.client.get(`/me/programs/${p.programId}`));
const itemsOf = (d: Json): Json[] => d.stages[0].courses[0].items;
const named = (d: Json, title: string): Json => itemsOf(d).find((i) => i.title === title)!;

describe('my programs', () => {
  it('lists only the programs the caller is enrolled in, with their progress', async () => {
    const list = ok(await e.learners[0]!.client.get('/me/programs')).items as Json[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      programId: p.programId,
      title: 'Employability',
      batchName: 'Batch 1',
      startDate: '2027-01-10',
      done: 0,
    });
    expect(list[0].total).toBe(itemsOf(await detail()).length);
    expect(ok(await e.learners[1]!.client.get('/me/programs')).items).toEqual([]);
    expect(ok(await admin.get('/me/programs')).items).toEqual([]);
  });

  it('says what holds each closed item closed, and opens it when the rule is met', async () => {
    let d = await detail();
    expect(d.placement).toMatchObject({ itemId: test.item.id, taken: false });
    expect(named(d, 'Intro').lock).toBeNull();
    expect(named(d, 'Next step').lock).toEqual({
      kind: 'after_complete',
      refTitle: 'Intro',
      minPercent: null,
      at: null,
    });
    expect(named(d, 'Much later').lock).toEqual({
      kind: 'date',
      refTitle: null,
      minPercent: null,
      at: '2090-06-01T09:00:00.000Z',
    });
    expect(named(d, 'For those who pass').lock).toMatchObject({
      kind: 'min_score',
      refTitle: test.item.title,
      minPercent: 70,
    });

    ok(await complete(e, 0, intro.id));
    await test.take(0, ['right']);
    d = await detail();
    expect(named(d, 'Intro').status).toBe('completed');
    expect(named(d, 'Next step').lock).toBeNull();
    expect(named(d, 'For those who pass').lock).toBeNull();
    expect(d.placement.taken).toBe(true);
    expect(d.done).toBe(itemsOf(d).filter((i) => i.status === 'completed' && i.required).length);
    expect(d.done).toBeGreaterThanOrEqual(1);
  });

  it('hides a program from someone not in it, from a removed learner and from another college', async () => {
    const gone = async (c: TestClient) => {
      for (const url of [`/me/programs/${p.programId}`, `/me/programs/${p.programId}/skills`])
        expect((await c.get(url)).statusCode, url).toBe(404);
    };
    await gone(e.learners[1]!.client);
    await gone(admin);
    await gone(await loginAs(t, B.host, B.memberEmail));
    expect(ok(await (await loginAs(t, B.host, B.memberEmail)).get('/me/programs')).items).toEqual(
      [],
    );
  });

  it('gives the exact skill score of the caller', async () => {
    await t.app.modules.skills.service.refreshTenant(A.tenantId);
    const s = ok(await e.learners[0]!.client.get(`/me/programs/${p.programId}/skills`));
    expect(s.asOf).not.toBeNull();
    expect(s.skills).toHaveLength(1);
    expect(s.skills[0]).toMatchObject({ name: 'Communication', percent: 100, level: 'Beginner' });
    expect(Number(s.skills[0].num)).toBe(Number(s.skills[0].den));
  });
});

describe('the streak', () => {
  it('names today in the college and the missed days that were forgiven', async () => {
    const me = e.learners[1]!;
    await award(t);
    // 10th, (11th missed: forgiven), 12th, (13th missed: a second gap within 7 days breaks the run), 14th
    for (const day of ['2027-03-10', '2027-03-12', '2027-03-14'])
      await event(owner, {
        tenantId: A.tenantId,
        membershipId: me.membershipId,
        offeringId: e.offeringId,
        at: `${day}T06:00:00.000Z`,
      });
    await award(t, new Date('2027-03-15T00:00:00.000Z'));
    const r = ok(await me.client.get('/me/rewards'));
    expect(r.forgivenDays).toEqual(['2027-03-11']);
    expect(r.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
