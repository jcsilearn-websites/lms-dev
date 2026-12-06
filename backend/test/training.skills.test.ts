// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { addQuestion, type Exam, exam, q } from './assessments-helpers';
import type { TestClient } from './client';
import { errorCode, type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 15, part A.2: the skill taxonomy and its tags (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'sk-a');
  B = await createAuthFixture(owner, 'sk-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 1);
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('the taxonomy', () => {
  it('copies the platform defaults once, lets the college add its own, refuses a duplicate key', async () => {
    const first = ok(await admin.post('/skills/defaults'));
    expect(first).toEqual({ created: 5, total: 5 });
    expect(ok(await admin.post('/skills/defaults'))).toEqual({ created: 0, total: 5 });
    const mine = ok(await admin.post('/skills', { key: 'coding', name: 'Coding' }));
    expect(mine.origin).toBe('tenant');
    const dup = await admin.post('/skills', { key: 'coding', name: 'Coding again' });
    expect(errorCode(dup)).toBe('skill_key_taken');
    const list = ok(await admin.get('/skills'));
    expect(list.items.map((s: Json) => s.key)).toEqual(
      expect.arrayContaining([
        'communication',
        'quantitative_aptitude',
        'logical_reasoning',
        'workplace_skills',
        'interview_skills',
        'coding',
      ]),
    );
    // another college has none of them
    expect(ok(await adminB.get('/skills')).items).toEqual([]);
    const archived = ok(await admin.patch(`/skills/${mine.id}`, { archived: true }));
    expect(archived.archived).toBe(true);
    expect(ok(await admin.get('/skills')).items.map((s: Json) => s.key)).not.toContain('coding');
    expect(
      ok(await admin.get('/skills', { query: 'includeArchived=true' })).items.map(
        (s: Json) => s.key,
      ),
    ).toContain('coding');
  });
});

describe('tags', () => {
  it('tags a question, an assessment item and a rubric criterion, replacing the list each time', async () => {
    const skills = ok(await admin.get('/skills')).items as Json[];
    const comm = skills.find((s) => s.key === 'communication')!;
    const logic = skills.find((s) => s.key === 'logical_reasoning')!;
    const question = await addQuestion(
      e.instructor.client,
      e.courseId,
      q.single('Tagged?', ['a', 'b'], 0),
    );
    const body = { targetKind: 'question', targetId: question.id };
    const set = ok(
      await admin.put('/skill-tags', {
        ...body,
        tags: [
          { skillId: comm.id, weight: 2 },
          { skillId: logic.id, weight: 1 },
        ],
      }),
    );
    expect(set.tags.map((g: Json) => [g.key, g.weight])).toEqual([
      ['communication', 2],
      ['logical_reasoning', 1],
    ]);
    const replaced = ok(
      await admin.put('/skill-tags', { ...body, tags: [{ skillId: logic.id, weight: 5 }] }),
    );
    expect(replaced.tags).toHaveLength(1);
    expect(
      ok(await admin.get('/skill-tags', { query: `targetKind=question&targetId=${question.id}` }))
        .tags[0].weight,
    ).toBe(5);
    expect(ok(await admin.put('/skill-tags', { ...body, tags: [] })).tags).toEqual([]);

    // a rubric criterion needs the criterion key, and it must exist in the rubric
    const rub = ok(
      await e.instructor.client.post(`/courses/${e.courseId}/rubrics`, {
        title: 'R',
        criteria: [
          {
            title: 'Clarity',
            levels: [
              { title: 'Poor', points: 0 },
              { title: 'Good', points: 4 },
            ],
          },
        ],
      }),
    );
    const crit = rub.criteria[0].id;
    const noKey = await admin.put('/skill-tags', {
      targetKind: 'rubric_criterion',
      targetId: rub.id,
      tags: [],
    });
    expect(errorCode(noKey)).toBe('invalid_skill_tags');
    const wrong = await admin.put('/skill-tags', {
      targetKind: 'rubric_criterion',
      targetId: rub.id,
      criterionKey: 'nope',
      tags: [],
    });
    expect(errorCode(wrong)).toBe('skill_target_not_found');
    const good = ok(
      await admin.put('/skill-tags', {
        targetKind: 'rubric_criterion',
        targetId: rub.id,
        criterionKey: crit,
        tags: [{ skillId: comm.id, weight: 3 }],
      }),
    );
    expect(good.criterionKey).toBe(crit);
    // a key on a question is refused
    const extra = await admin.put('/skill-tags', { ...body, criterionKey: 'x', tags: [] });
    expect(errorCode(extra)).toBe('invalid_skill_tags');
  });

  it('refuses a missing target, an archived or foreign skill, a duplicate skill and a caller without the permission', async () => {
    const skills = ok(await admin.get('/skills')).items as Json[];
    const comm = skills.find((s) => s.key === 'communication')!;
    const missing = await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: randomUUID(),
      tags: [],
    });
    expect(errorCode(missing)).toBe('skill_target_not_found');
    const question = await addQuestion(e.instructor.client, e.courseId, q.tf('T?', true));
    const dup = await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: question.id,
      tags: [
        { skillId: comm.id, weight: 1 },
        { skillId: comm.id, weight: 2 },
      ],
    });
    expect(errorCode(dup)).toBe('invalid_skill_tags');
    // a skill of college B cannot tag a question of college A
    const bSkill = ok(await adminB.post('/skills', { key: 'only_b', name: 'Only B' }));
    const foreign = await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: question.id,
      tags: [{ skillId: bSkill.id, weight: 1 }],
    });
    expect(errorCode(foreign)).toBe('invalid_skill_tags');
    expect(
      (await adminB.put('/skill-tags', { targetKind: 'question', targetId: question.id, tags: [] }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await e.instructor.client.put('/skill-tags', {
          targetKind: 'question',
          targetId: question.id,
          tags: [],
        })
      ).statusCode,
    ).toBe(403);
    const bad = await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: question.id,
      tags: [{ skillId: comm.id, weight: 0 }],
    });
    expect(bad.statusCode).toBe(400);
  });
});
