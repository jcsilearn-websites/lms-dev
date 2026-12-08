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
  q,
  readAttempt,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import type { TestClient } from './client';
import {
  doc,
  errorCode,
  type Json,
  loginAs,
  newCourse,
  newOffering,
  ok,
  type Structure,
  structure,
} from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 15, part A.3: unlock rules are enforced where content is opened and attempts start, not only in the outline (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let st: Structure;
let e: Exam;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'ul-a');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 3);
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const ins = e0();
function e0() {
  return {
    text: async (title: string, moduleId = e.moduleId): Promise<Json> =>
      ok(
        await e.instructor.client.post(`/offerings/${e.offeringId}/modules/${moduleId}/items`, {
          kind: 'text',
          title,
          body: doc(title),
          published: true,
        }),
      ),
    module: async (title: string): Promise<Json> => {
      const m = ok(await e.instructor.client.post(`/offerings/${e.offeringId}/modules`, { title }));
      ok(
        await e.instructor.client.patch(`/offerings/${e.offeringId}/modules/${m.id}`, {
          published: true,
        }),
      );
      return m;
    },
  };
}
const ruleUrl = () => `/offerings/${e.offeringId}/unlock-rules`;
const addRule = (c: TestClient, body: Json) => c.post(ruleUrl(), body);
const itemOf = (c: TestClient, id: string) => c.get(`/offerings/${e.offeringId}/items/${id}`);
const complete = (c: TestClient, id: string) =>
  c.post(`/offerings/${e.offeringId}/items/${id}/progress/complete`);

describe('rules on items', () => {
  it('hides the item AND refuses a direct request, then opens once the prerequisite is complete', async () => {
    const a = await ins.text('Intro');
    const b = await ins.text('Advanced');
    ok(
      await addRule(e.instructor.client, {
        targetKind: 'item',
        targetId: b.id,
        ruleKind: 'after_complete',
        refItemId: a.id,
      }),
    );
    const l = e.learners[0]!.client;
    const locked = ok(await itemOf(l, b.id));
    expect(locked.locked).toBe(true);
    expect(locked.body).toBeNull();
    // a direct progress call on the locked item is refused like a hidden item
    const direct = await complete(l, b.id);
    expect(direct.statusCode).toBe(404);
    expect(errorCode(direct)).toBe('item_not_found');
    // staff are never blocked
    expect(ok(await itemOf(e.instructor.client, b.id)).locked).toBe(false);
    ok(await complete(l, a.id));
    expect(ok(await itemOf(l, b.id)).locked).toBe(false);
    ok(await complete(l, b.id));
    // another learner is still locked
    expect(ok(await itemOf(e.learners[1]!.client, b.id)).locked).toBe(true);
  });

  it('a date rule locks until the instant', async () => {
    const x = await ins.text('Dated');
    const future = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(); // date-ok: wide margin, an instant sent to the API
    ok(
      await addRule(e.instructor.client, {
        targetKind: 'item',
        targetId: x.id,
        ruleKind: 'date',
        unlockAt: future,
      }),
    );
    expect(ok(await itemOf(e.learners[0]!.client, x.id)).locked).toBe(true);
    // the verdict function with explicit instants
    const [{ blocked: before }] = (
      await owner.query(
        `SELECT lms.unlock_blocked($1, (SELECT id FROM lms.course_participants WHERE offering_id = $2 AND membership_id = $3), $4, NULL, $5::timestamptz) AS blocked`,
        [
          A.tenantId,
          e.offeringId,
          e.learners[0]!.membershipId,
          x.id,
          new Date(Date.parse(future) - 1000).toISOString(),
        ],
      )
    ).rows;
    const [{ blocked: after }] = (
      await owner.query(
        `SELECT lms.unlock_blocked($1, (SELECT id FROM lms.course_participants WHERE offering_id = $2 AND membership_id = $3), $4, NULL, $5::timestamptz) AS blocked`,
        [A.tenantId, e.offeringId, e.learners[0]!.membershipId, x.id, future],
      )
    ).rows;
    expect(before).toMatch(/^date:/);
    expect(after).toBeNull();
  });

  it('a module rule locks every item in it', async () => {
    const m = await ins.module('Week 2');
    const inside = await ins.text('Inside', m.id);
    const gate = await ins.text('Gate');
    ok(
      await addRule(e.instructor.client, {
        targetKind: 'module',
        targetId: m.id,
        ruleKind: 'after_complete',
        refItemId: gate.id,
      }),
    );
    const l = e.learners[0]!.client;
    expect(ok(await itemOf(l, inside.id)).locked).toBe(true);
    ok(await complete(l, gate.id));
    expect(ok(await itemOf(l, inside.id)).locked).toBe(false);
  });
});

describe('a score rule and the attempt start', () => {
  it('refuses a direct attempt start while the prerequisite is unmet, allows it after; a score rule needs the score', async () => {
    const c = e.instructor.client;
    const q1 = await addQuestion(c, e.courseId, q.single('Q one', ['Right', 'Wrong'], 0));
    const q2 = await addQuestion(c, e.courseId, q.single('Q two', ['Yes', 'No'], 0));
    const first = await addAssessment(e, {
      title: 'First quiz',
      slots: [fixed(q1.id), fixed(q2.id)],
    });
    const second = await addAssessment(e, { title: 'Second quiz', slots: [fixed(q1.id)] });
    const bad = await addRule(c, {
      targetKind: 'item',
      targetId: second.id,
      ruleKind: 'min_score',
      refItemId: first.id,
    });
    expect(errorCode(bad)).toBe('invalid_unlock_rule'); // no percentage
    ok(
      await addRule(c, {
        targetKind: 'item',
        targetId: second.id,
        ruleKind: 'min_score',
        refItemId: first.id,
        minPercent: 50,
      }),
    );
    const l = e.learners[0]!;
    // the bypass attempt: start the locked assessment directly
    const direct = await l.client.post(`/offerings/${e.offeringId}/items/${second.id}/attempts`);
    expect([403, 404]).toContain(direct.statusCode);
    expect(direct.statusCode).toBeGreaterThanOrEqual(400);
    // one of two right = exactly 50 % passes; zero of two (separate learner) does not
    const a1 = await startAttempt(e, l, first.id);
    const paper = await readAttempt(e, l, a1.attemptId);
    ok(
      await save(e, l, a1.attemptId, [
        {
          position: 1,
          answer: { o: [learnerOption(paper, 'Q one', 'Right')] },
          rev: 1,
          at: Date.now(),
        },
        {
          position: 2,
          answer: { o: [learnerOption(paper, 'Q two', 'No')] },
          rev: 1,
          at: Date.now(),
        },
      ]),
    );
    ok(await submit(e, l, a1.attemptId));
    await startAttempt(e, l, second.id);
    const m = e.learners[1]!;
    const b1 = await startAttempt(e, m, first.id);
    const paperM = await readAttempt(e, m, b1.attemptId);
    ok(
      await save(e, m, b1.attemptId, [
        {
          position: 1,
          answer: { o: [learnerOption(paperM, 'Q one', 'Wrong')] },
          rev: 1,
          at: Date.now(),
        },
        {
          position: 2,
          answer: { o: [learnerOption(paperM, 'Q two', 'No')] },
          rev: 1,
          at: Date.now(),
        },
      ]),
    );
    ok(await submit(e, m, b1.attemptId));
    const still = await m.client.post(`/offerings/${e.offeringId}/items/${second.id}/attempts`);
    expect(still.statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe('what a rule may not do', () => {
  it('refuses self-reference, a prerequisite inside the locked module, a cycle and an item of another offering', async () => {
    const c = e.instructor.client;
    const a = await ins.text('CycA');
    const b = await ins.text('CycB');
    const self = await addRule(c, {
      targetKind: 'item',
      targetId: a.id,
      ruleKind: 'after_complete',
      refItemId: a.id,
    });
    expect(errorCode(self)).toBe('invalid_unlock_rule');
    ok(
      await addRule(c, {
        targetKind: 'item',
        targetId: a.id,
        ruleKind: 'after_complete',
        refItemId: b.id,
      }),
    );
    const cycle = await addRule(c, {
      targetKind: 'item',
      targetId: b.id,
      ruleKind: 'after_complete',
      refItemId: a.id,
    });
    expect(cycle.statusCode).toBe(409);
    expect(errorCode(cycle)).toBe('unlock_cycle');
    const m = await ins.module('Own');
    const inside = await ins.text('InOwn', m.id);
    const selfModule = await addRule(c, {
      targetKind: 'module',
      targetId: m.id,
      ruleKind: 'after_complete',
      refItemId: inside.id,
    });
    expect(errorCode(selfModule)).toBe('invalid_unlock_rule');
    // an item of ANOTHER offering
    const o2 = await newOffering(admin, (await newCourse(admin)).id, st.termId);
    ok(
      await admin.post(`/offerings/${o2.id}/participants`, {
        userId: e.instructor.userId,
        participation: 'instructor',
      }),
    );
    const m2 = ok(await c.post(`/offerings/${o2.id}/modules`, { title: 'Other' }));
    const foreign = ok(
      await c.post(`/offerings/${o2.id}/modules/${m2.id}/items`, {
        kind: 'text',
        title: 'Foreign',
        body: doc('x'),
        published: true,
      }),
    );
    const cross = await addRule(c, {
      targetKind: 'item',
      targetId: a.id,
      ruleKind: 'after_complete',
      refItemId: foreign.id,
    });
    expect(errorCode(cross)).toBe('invalid_unlock_rule');
  });

  it('a learner and an assistant cannot create a rule; an administrator cannot (no course.edit); the instructor can', async () => {
    const a = await ins.text('Perm');
    const body = {
      targetKind: 'item',
      targetId: a.id,
      ruleKind: 'date',
      unlockAt: '2030-01-01T00:00:00.000Z',
    };
    expect((await addRule(e.learners[0]!.client, body)).statusCode).toBe(403);
    expect((await addRule(e.assistant.client, body)).statusCode).toBe(403);
    expect((await addRule(admin, body)).statusCode).toBe(403);
    expect((await addRule(e.instructor.client, body)).statusCode).toBe(201);
    const list = ok(await admin.get(ruleUrl()));
    expect(list.items.length).toBeGreaterThan(0);
    expect((await e.learners[0]!.client.get(ruleUrl())).statusCode).toBe(403);
  });
});

describe('administrator override', () => {
  it('opens one target for ONE learner, is audited with the reason, can be revoked, and is idempotent', async () => {
    const a = await ins.text('OvA');
    const b = await ins.text('OvB');
    ok(
      await addRule(e.instructor.client, {
        targetKind: 'item',
        targetId: b.id,
        ruleKind: 'after_complete',
        refItemId: a.id,
      }),
    );
    const l = e.learners[2]!;
    const pid = (
      await owner.query(
        `SELECT id FROM lms.course_participants WHERE offering_id = $1 AND membership_id = $2`,
        [e.offeringId, l.membershipId],
      )
    ).rows[0].id;
    const url = `/offerings/${e.offeringId}/unlock-overrides`;
    const body = {
      participantId: pid,
      targetKind: 'item',
      targetId: b.id,
      reason: 'Transferred mid-course',
    };
    expect((await e.learners[0]!.client.post(url, body)).statusCode).toBe(403);
    const g = ok(await admin.post(url, body));
    const again = ok(await admin.post(url, body));
    expect(again.id).toBe(g.id);
    expect(ok(await itemOf(l.client, b.id)).locked).toBe(false);
    expect(ok(await itemOf(e.learners[0]!.client, b.id)).locked).toBe(true);
    const audit = await owner.query(
      `SELECT metadata FROM lms.audit_log WHERE tenant_id = $1 AND action = 'unlock.override.grant' AND target_id = $2`,
      [A.tenantId, g.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].metadata.reason).toBe('Transferred mid-course');
    const bad = await admin.post(url, { ...body, reason: 'x' });
    expect(bad.statusCode).toBe(400);
    const rev = ok(await admin.delete(`${url}/${g.id}`));
    expect(rev.revokedAt).not.toBeNull();
    expect(ok(await itemOf(l.client, b.id)).locked).toBe(true);
    // a revoked override stays on record
    expect(
      (await owner.query(`SELECT 1 FROM lms.unlock_overrides WHERE id = $1`, [g.id])).rows,
    ).toHaveLength(1);
  });
});

describe('override by a trainer, with an end', () => {
  const locked = async (title: string) => {
    const a = await ins.text(`${title}-first`);
    const b = await ins.text(`${title}-second`);
    ok(
      await addRule(e.instructor.client, {
        targetKind: 'item',
        targetId: b.id,
        ruleKind: 'after_complete',
        refItemId: a.id,
      }),
    );
    return b.id as string;
  };
  const participantOf = async (membershipId: string): Promise<string> =>
    (
      await owner.query(
        `SELECT id FROM lms.course_participants WHERE offering_id = $1 AND membership_id = $2`,
        [e.offeringId, membershipId],
      )
    ).rows[0].id;
  const outlineItem = async (c: TestClient, id: string): Promise<Json> =>
    ok(await c.get(`/offerings/${e.offeringId}/outline`))
      .modules.flatMap((m: Json) => m.items)
      .find((i: Json) => i.id === id);
  const url = () => `/offerings/${e.offeringId}/unlock-overrides`;

  it('instructors and assistants of the offering may open it; the learner is told; others are refused', async () => {
    const target = await locked('Trainer');
    const l = e.learners[0]!;
    const body = {
      participantId: await participantOf(l.membershipId),
      targetKind: 'item',
      targetId: target,
      reason: 'Was in hospital',
    };
    expect((await outlineItem(l.client, target)).openedForYou).toBe(false);
    const g = ok(await e.assistant.client.post(url(), body));
    expect(g.learnerName).toContain('Learner1');
    expect(g.expiresAt).toBeNull();
    const mine = await outlineItem(l.client, target);
    expect(mine.locked).toBe(false);
    expect(mine.openedForYou).toBe(true);
    // the reason is for the people who may grant it, never for the learner
    expect(JSON.stringify(mine)).not.toContain('hospital');
    expect((await e.learners[1]!.client.get(url())).statusCode).toBe(403);
    const list = ok(await e.instructor.client.get(url()));
    expect(list.items.find((o: Json) => o.id === g.id).reason).toBe('Was in hospital');
    // staff see content as it is, without the learner's badge
    expect((await outlineItem(e.instructor.client, target)).openedForYou).toBe(false);
    ok(await e.instructor.client.delete(`${url()}/${g.id}`));
    expect((await outlineItem(l.client, target)).locked).toBe(true);
  });

  it('ends by itself at expiresAt, refuses a past time, and can be granted again', async () => {
    const target = await locked('Expiry');
    const l = e.learners[1]!;
    const body = {
      participantId: await participantOf(l.membershipId),
      targetKind: 'item',
      targetId: target,
      reason: 'One week more',
    };
    const past = await e.instructor.client.post(url(), {
      ...body,
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    expect(past.statusCode).toBe(400);
    expect(past.json().error.details[0].path).toBe('expiresAt');
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const g = ok(await e.instructor.client.post(url(), { ...body, expiresAt: until }));
    expect(g.expiresAt).not.toBeNull();
    expect(ok(await itemOf(l.client, target)).openedForYou).toBe(true);
    await owner.query(
      `UPDATE lms.unlock_overrides SET expires_at = now() - interval '1 second' WHERE id = $1`,
      [g.id],
    );
    const after = ok(await itemOf(l.client, target));
    expect(after.locked).toBe(true);
    expect(after.openedForYou).toBe(false);
    const renewed = ok(await e.instructor.client.post(url(), { ...body, reason: 'Again' }));
    expect(renewed.id).toBe(g.id);
    expect(renewed.reason).toBe('Again');
    expect(renewed.expiresAt).toBeNull();
    expect(ok(await itemOf(l.client, target)).locked).toBe(false);
    const audit = await owner.query(
      `SELECT metadata FROM lms.audit_log WHERE action = 'unlock.override.grant' AND target_id = $1 ORDER BY created_at, id`,
      [g.id],
    );
    expect(audit.rows.map((r) => r.metadata.reason)).toEqual(['One week more', 'Again']);
  });

  it('is invisible to another college and to an instructor of another offering', async () => {
    const B = await createAuthFixture(owner, 'ul-b');
    const adminB = await loginAs(t, B.host, B.adminEmail);
    expect((await adminB.get(url())).statusCode).toBe(404);
    const body = {
      participantId: await participantOf(e.learners[0]!.membershipId),
      targetKind: 'item',
      targetId: await locked('Other'),
      reason: 'Not yours',
    };
    expect((await adminB.post(url(), body)).statusCode).toBe(404);
    const other = await exam(owner, t, A, admin, st, 1);
    expect((await other.instructor.client.post(url(), body)).statusCode).toBe(404);
    expect((await other.instructor.client.get(url())).statusCode).toBe(404);
  });
});
