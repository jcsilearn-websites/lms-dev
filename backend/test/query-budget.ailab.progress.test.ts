import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// QUERY BUDGETS of step 16 part 4b (lab progress and the staff summary; rules in query-budget.test.ts). Each number is the MEASURED count.
//   - both routes are ONE statement for the member, the college switch, the rules check and the aggregate, so a read is 4 (session lookup,
//     BEGIN + set_config, the statement, COMMIT); nothing is cached and nothing is written.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
const over: string[] = [];

const run = async (
  name: string,
  fn: () => Promise<{ statusCode: number; body: string }>,
  max: number,
) => {
  t.statements.reset();
  const r = await fn();
  expect(r.statusCode, `${name}: ${r.body}`).toBeLessThan(300);
  await t.app.modules.background.drain();
  const s = t.statements.statements;
  process.stdout.write(`ROUND-TRIPS ${name}: ${s.length} (budget ${max})\n`);
  if (s.length > max)
    over.push(
      `${name} used ${s.length} (budget ${max}):\n  ${s.map((x) => x.replace(/\s+/g, ' ').slice(0, 90)).join('\n  ')}`,
    );
  return r;
};

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'prog-bud');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  [admin, member] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
  ]);
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

describe('lab progress round trips', () => {
  it('stays inside the budgets', async () => {
    await run('GET progress', () => member.get('/ailab/progress'), 4);
    await run('GET summary', () => admin.get('/ailab/manage/summary'), 4);
    expect(over, over.join(String.fromCharCode(10))).toEqual([]);
  });
});
