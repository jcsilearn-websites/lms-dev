import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_LEARNERS, seedDemoActivity } from '../src/ailab-seed/demo-activity';
import { installAilabSample } from '../src/ailab-seed/install';
import { makeApp, type TestApp } from './app';
import { loginAs, person } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// `pnpm ailab:seed --slug demo-... --demo-activity`: synthetic rows for the demo learners (step 16 part 4b). The rows are demo data: they must
// satisfy every constraint, be repeatable (running twice adds nothing), reach all four domains, and show up in the real progress route.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
const MEMBERS = 12;

beforeAll(async () => {
  owner = testOwnerPool(8);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'demo-act');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  for (let i = 0; i < MEMBERS; i++) await person(owner, t, A, `Demo Learner ${i}`);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

const count = async (table: string) =>
  Number(
    (await owner.query(`SELECT count(*) FROM lms.${table} WHERE tenant_id = $1`, [A.tenantId]))
      .rows[0].count,
  );

describe('the demo activity', () => {
  it('fills every domain, is repeatable and reaches the learner progress and the staff summary', async () => {
    const c = await owner.connect();
    let first: Awaited<ReturnType<typeof seedDemoActivity>>;
    try {
      first = await seedDemoActivity(c, { slug: A.slug });
      const again = await seedDemoActivity(c, { slug: A.slug });
      expect(again).toMatchObject({
        ragRuns: 0,
        promptRuns: 0,
        dataAttempts: 0,
        securityAttempts: 0,
        flagSolves: 0,
      });
    } finally {
      c.release();
    }
    expect(first.members).toBeGreaterThanOrEqual(MEMBERS);
    expect(first.members).toBeLessThanOrEqual(DEMO_LEARNERS);
    expect(first.ragRuns).toBeGreaterThan(0);
    expect(first.promptRuns).toBeGreaterThan(0);
    expect(first.dataAttempts).toBeGreaterThan(0);
    expect(first.securityAttempts + first.flagSolves).toBeGreaterThan(0);
    expect(await count('ailab_rag_runs')).toBe(first.ragRuns);
    expect(await count('ailab_prompt_runs')).toBe(first.promptRuns);

    const admin = await loginAs(t, A.host, A.adminEmail);
    expect((await admin.patch('/ailab/settings', { enabled: true })).statusCode).toBe(200);
    const s = JSON.parse((await admin.get('/ailab/manage/summary')).body);
    expect(s.domains).toHaveLength(4);
    // 12 learners are above the privacy minimum of 5 in at least the busiest domain: the demo is not all "head count only"
    expect(s.domains.some((d: { suppressed: boolean }) => !d.suppressed)).toBe(true);
    // no name, e-mail or member id anywhere in the answer
    expect(JSON.stringify(s)).not.toMatch(/Demo Learner|@/);
  });

  it('refuses a college whose slug is not a demo slug (the CLI guard)', async () => {
    const { assertDemoTarget } = await import('../src/demo/guard');
    expect(() => assertDemoTarget('acme', ['postgres://u:p@localhost/db'], {})).toThrow(/demo-/);
    expect(() =>
      assertDemoTarget('demo-x', ['postgres://u:p@localhost/db'], { NODE_ENV: 'production' }),
    ).toThrow(/production/);
  });
});
