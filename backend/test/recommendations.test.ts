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
import { complete, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// Step 15 C.3: a placement test is an ordinary assessment scored by THE skill scorer; recommendations are explained rules over the gaps.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;
let skills: Record<string, Json>;
let p: { programId: string; batchId: string };
let placement: Json;
let readComm: Json;
let readLogic: Json;
let locked: Json;

const mine = (c: TestClient, programId = p.programId) =>
  c.get(`/me/programs/${programId}/recommendations`);
const rollup = () => t.app.modules.skills.service.refreshTenant(A.tenantId);
const tag = (targetKind: string, targetId: string, skillId: string) =>
  admin.put('/skill-tags', { targetKind, targetId, tags: [{ skillId, weight: 1 }] });

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'rc-a');
  B = await createAuthFixture(owner, 'rc-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 3);
  skills = await defaultSkills(admin);
  const test = await quiz(e, [
    { stem: 'Placement communication', options: ['right', 'wrong'], correct: 0, points: 1 },
    { stem: 'Placement logic', options: ['right', 'wrong'], correct: 0, points: 1 },
  ]);
  placement = test.item;
  const comm = skills.communication!.id;
  const logic = skills.logical_reasoning!.id;
  ok(await tag('question', test.questions[0]!.id, comm));
  ok(await tag('question', test.questions[1]!.id, logic));
  readComm = await textItem(e, 'How to say it');
  readLogic = await textItem(e, 'How to reason');
  locked = await textItem(e, 'Advanced talking');
  ok(await tag('content_item', readComm.id, comm));
  ok(await tag('content_item', readLogic.id, logic));
  ok(await tag('content_item', locked.id, comm));
  ok(
    await e.instructor.client.post(`/offerings/${e.offeringId}/unlock-rules`, {
      targetKind: 'item',
      targetId: locked.id,
      ruleKind: 'after_complete',
      refItemId: readComm.id,
    }),
  );
  p = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
    skills: [comm, logic].map((skillId) => ({
      skillId,
      levels: [{ name: 'Beginner', minPercent: 0 }],
    })),
  });
  ok(await admin.put(`/training-programs/${p.programId}/placement`, { itemId: placement.id }));
  // learner 0 is weak in communication, strong in logic; learner 1 the other way round; learner 2 has not taken it
  await test.take(0, ['wrong', 'right']);
  await test.take(1, ['right', 'wrong']);
  await rollup();
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('the placement profile', () => {
  it('is written from the placement test by the one scorer, and only from it', async () => {
    const rows = await owner.query(
      `SELECT s.key, d.num::numeric(10,2)::text AS num, d.den::numeric(10,2)::text AS den FROM lms.diagnostic_scores d
         JOIN lms.skills s ON s.id = d.skill_id WHERE d.membership_id = $1 ORDER BY s.key`,
      [e.learners[0]!.membershipId],
    );
    expect(rows.rows).toEqual([
      { key: 'communication', num: '0.00', den: '1.00' },
      { key: 'logical_reasoning', num: '1.00', den: '1.00' },
    ]);
    // the same numbers as the skill rollup of that evidence
    const same = await owner.query(
      `SELECT count(*)::int AS n FROM lms.diagnostic_scores d JOIN lms.learner_skill_scores s
          ON s.tenant_id = d.tenant_id AND s.program_id = d.program_id AND s.membership_id = d.membership_id AND s.skill_id = d.skill_id
         AND s.num = d.num AND s.den = d.den WHERE d.tenant_id = $1`,
      [A.tenantId],
    );
    expect(same.rows[0].n).toBe(4);
  });
});

describe('recommendations', () => {
  it('say what is weak and why each item helps, open items first, locked ones marked', async () => {
    const r = ok(await mine(e.learners[0]!.client));
    expect(r.asOf).not.toBeNull();
    expect(r.gaps[0]).toMatchObject({ percent: 0, weak: true, source: 'work' });
    expect(r.gaps.filter((g: Json) => g.weak)).toHaveLength(1);
    expect(r.items.map((i: Json) => [i.title, i.locked])).toEqual([
      ['How to say it', false],
      ['Advanced talking', true],
    ]);
    expect(r.items[0].reason).toBe('Weak in Communication: this item trains Communication.');
  });

  it("are each learner's own", async () => {
    const other = ok(await mine(e.learners[1]!.client));
    expect(other.items.map((i: Json) => i.title)).toEqual(['How to reason']);
    // nothing known, nothing claimed
    const fresh = ok(await mine(e.learners[2]!.client));
    expect(fresh.items).toEqual([]);
    expect(fresh.gaps.every((g: Json) => g.percent === null && !g.weak)).toBe(true);
    // an administrator has no recommendations of their own here, and cannot ask for somebody else's
    expect(errorCode(await mine(admin))).toBe('program_not_found');
    const outsider = await person(owner, t, A, 'Outsider');
    expect(errorCode(await mine(outsider.client))).toBe('program_not_found');
  });

  it('move on when work is done, and follow the college rules (data, not code)', async () => {
    ok(await complete(e, 0, readComm.id));
    // a changed rule is used at once (the cached answer is dropped with it)
    ok(await admin.patch('/recommendations/settings', { maxItems: 5, showLocked: true }));
    const r = ok(await mine(e.learners[0]!.client));
    expect(r.items.map((i: Json) => [i.title, i.locked])).toEqual([['Advanced talking', false]]);
    ok(await admin.patch('/recommendations/settings', { maxItems: 0 }));
    expect(ok(await mine(e.learners[0]!.client)).items).toEqual([]);
    ok(await admin.patch('/recommendations/settings', { maxItems: 5, targetPercent: 100 }));
    expect(ok(await mine(e.learners[1]!.client)).items.length).toBeGreaterThan(0);
  });

  it('a placement test must be an assessment of the program, and another college can reach nothing', async () => {
    expect(
      errorCode(
        await admin.put(`/training-programs/${p.programId}/placement`, { itemId: readComm.id }),
      ),
    ).toBe('not_a_placement_item');
    expect(
      errorCode(
        await adminB.put(`/training-programs/${p.programId}/placement`, { itemId: placement.id }),
      ),
    ).toBe('program_not_found');
    const theirs = await person(owner, t, B, 'Theirs');
    expect(errorCode(await mine(theirs.client))).toBe('program_not_found');
    // removing it is possible, and the profile follows at the next run
    ok(await admin.put(`/training-programs/${p.programId}/placement`, { itemId: null }));
    await rollup();
    const left = await owner.query(
      'SELECT count(*)::int AS n FROM lms.diagnostic_scores WHERE tenant_id = $1',
      [A.tenantId],
    );
    expect(left.rows[0].n).toBe(0);
  });
});
