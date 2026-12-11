import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/core/uuid';
import type { CurriculumOutline } from '../src/modules/curriculum';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, resetLms, testOwnerPool } from './support';

// The two curriculum reads (step 17, ADR 0037) over the real database, with their round-trip budgets: session lookup, BEGIN with the
// tenant, the stored outline, the caller's progress (or the exam counts), COMMIT = 5.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let member: TestClient;
let otherMember: TestClient;

const ref = (title: string) => ({ title, itemId: newId() });
const outline: CurriculumOutline = {
  title: 'Track of college A',
  outcomesStatus: 'draft',
  programOutcomes: [],
  domains: [
    {
      key: 'llm',
      title: 'LLM',
      levels: [
        {
          key: 'f',
          title: 'Foundation',
          courseCode: 'X-F',
          offeringId: newId(),
          hours: 4,
          modules: [
            {
              title: 'M',
              hours: 1,
              lessons: [{ ...ref('L'), topics: [], minutes: 60 }],
              quiz: { ...ref('Q'), questions: 8 },
            },
          ],
          exam: { ...ref('E'), paper: 30, bank: 36 },
          assignment: ref('A'),
          outcomes: [],
          labs: [],
        },
      ],
    },
  ],
  capstone: { offeringId: newId(), assignments: [], final: ref('F') },
};

beforeAll(async () => {
  await resetLms();
  owner = testOwnerPool(4);
  t = makeApp({ logLevel: 'error', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'cur-a');
  B = await createAuthFixture(owner, 'cur-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  member = await loginAs(t, A.host, A.memberEmail);
  otherMember = await loginAs(t, B.host, B.memberEmail);
});

afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('before anything is installed', () => {
  it('says there is no track', async () => {
    expect((await member.get('/curriculum/path')).json()).toMatchObject({ installed: false });
    expect((await admin.get('/curriculum/manage')).json()).toMatchObject({ installed: false });
  });
});

describe('with an installed track', () => {
  beforeAll(async () => {
    const program = newId();
    await owner.query(
      `INSERT INTO lms.training_programs (id, tenant_id, code, title, request_key, created_by) VALUES ($1, $2, 'CUR', 'Cur', $3, $4)`,
      [program, A.tenantId, newId(), A.adminUserId],
    );
    await owner.query(
      `INSERT INTO lms.curriculum_installs (tenant_id, program_id, package_code, package_version, outline) VALUES ($1, $2, 'CUR', 1, $3)`,
      [A.tenantId, program, JSON.stringify(outline)],
    );
  });

  const budgeted = async (c: TestClient, url: string) => {
    await c.get(url);
    await t.app.modules.background.drain();
    t.statements.reset();
    const r = await c.get(url);
    await t.app.modules.background.drain();
    expect(r.statusCode, r.body).toBe(200);
    expect(t.statements.statements.length).toBeLessThanOrEqual(5);
    return r.json();
  };

  it('gives a member their own path: no course link without enrolment', async () => {
    const p = await budgeted(member, '/curriculum/path');
    expect(p.title).toBe('Track of college A');
    expect(p.next).toBeNull();
    expect(p.domains[0].levels[0]).toMatchObject({ offeringId: null, done: 0, total: 4 });
  });

  it('gives an administrator the syllabus with no counts below the minimum', async () => {
    const v = await budgeted(admin, '/curriculum/manage');
    expect(v.domains[0].levels[0]).toMatchObject({
      learners: null,
      attempted: null,
      passPercent: null,
    });
  });

  it('is not seen by another college, and not by a member as staff', async () => {
    expect((await otherMember.get('/curriculum/path')).json()).toMatchObject({ installed: false });
    expect((await member.get('/curriculum/manage')).statusCode).toBe(403);
  });
});
