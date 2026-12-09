import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { makeZip, project } from '../src/modules/ailab/__tests__/zip-fixture';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// QUERY BUDGETS of step 16 part 3 (data challenges and the project check; rules in query-budget.test.ts). Each number is the MEASURED count.
//   - a learner read is 4 (session lookup, BEGIN + set_config, ONE statement that holds the lab gate and the read, COMMIT);
//   - the attempt is 5: the context read (member, challenge, expected values come from code, never the database) and then ONE statement
//     that checks the key, bumps the counter and inserts the attempt (the cap is atomic in that statement); grading is plain code;
//   - a file or ZIP download is 4: the data is generated from the seed, never stored;
//   - the project check is 4: ONE statement applies the 5-a-minute gate and inserts the report; the zip is parsed with no connection held;
//   - a staff list is 5 (the staff gate is its own statement); the answer-key lookup is 6 (it adds its audit row in the same transaction);
//   - a staff PATCH is 8 (gate, read before, update, audit row with before and after, read after, a rare admin action).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
let challenge = '';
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
  A = await createAuthFixture(owner, 'dch-bud');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  challenge = (
    await owner.query('SELECT id FROM lms.ailab_data_challenges WHERE tenant_id = $1', [A.tenantId])
  ).rows[0].id;
  [admin, member] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
  ]);
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(() => {
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
});

function multipart(zip: Buffer) {
  const boundary = '----budget';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.zip"\r\nContent-Type: application/zip\r\n\r\n`,
  );
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body: Buffer.concat([head, zip, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  };
}

describe('data challenge round trips', () => {
  it('stays inside the budgets', async () => {
    await run('GET challenges', () => member.get('/ailab/data/challenges'), 4);
    await run('GET challenge', () => member.get(`/ailab/data/challenges/${challenge}`), 4);
    await run(
      'GET file',
      () => member.get(`/ailab/data/challenges/${challenge}/files/orders.csv`),
      4,
    );
    await run('GET zip', () => member.get(`/ailab/data/challenges/${challenge}/files.zip`), 4);
    await run(
      'POST attempt',
      () =>
        member.post(`/ailab/data/challenges/${challenge}/attempts`, {
          answers: { net_revenue: '1' },
          requestKey: 'budget-key-0001',
        }),
      5,
    );
    await run(
      'POST attempt (same key)',
      () =>
        member.post(`/ailab/data/challenges/${challenge}/attempts`, {
          answers: { net_revenue: '1' },
          requestKey: 'budget-key-0001',
        }),
      5,
    );
    await run(
      'GET my attempts',
      () => member.get(`/ailab/data/challenges/${challenge}/attempts`),
      4,
    );
    await run(
      'GET leaderboard',
      () => member.get(`/ailab/data/challenges/${challenge}/leaderboard`),
      4,
    );
    await run(
      'POST project check',
      () => member.request('POST', '/ailab/data/project-check', multipart(makeZip(project({})))),
      4,
    );
    await run('GET my project checks', () => member.get('/ailab/data/project-checks'), 4);
    await run('GET manage list', () => admin.get('/ailab/manage/data/challenges'), 5);
    await run(
      'PATCH manage',
      () => admin.patch(`/ailab/manage/data/challenges/${challenge}`, { attemptsCap: 6 }),
      8,
    );
    await run(
      'GET answer key (audited)',
      () =>
        admin.get(
          `/ailab/manage/data/challenges/${challenge}/members/${A.memberMembershipId}/answer-key`,
        ),
      6,
    );
    expect(over, over.join('\n')).toEqual([]);
  });
});
