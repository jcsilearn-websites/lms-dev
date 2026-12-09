import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { SECURITY_RULES_VERSION } from '../src/contracts';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { loginAs } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// QUERY BUDGETS of step 16 part 4 (the Security Lab; rules in query-budget.test.ts). Each number is the MEASURED count.
//   - a learner read is 4 (session lookup, BEGIN + set_config, ONE statement that holds the lab gate, the rules check and the read, COMMIT);
//   - the attempt is 5 (the context read, then ONE statement for key, counter and insert; grading and the paper are plain code from the seed);
//   - a flag guess is 5 (the context read, then ONE statement that counts or solves); a guess on a LOCKED or solved puzzle is 6: the upsert
//     returns no row, so the state is read once more (the refused path only);
//   - a file or ZIP download is 4: everything is generated from the seed, never stored;
//   - accepting the rules is 6 (member + switch, the insert, its audit row; once per person and version, never on a hot path);
//   - a staff list is 5 (the staff gate is its own statement), the answer-key lookup 6 (it adds its audit row), a staff PATCH 8.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let member: TestClient;
const id = { logs: '', code: '', flags: '' };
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
const idOf = async (k: string) =>
  (
    await owner.query(
      'SELECT id FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND key = $2',
      [A.tenantId, k],
    )
  ).rows[0].id;

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'sec-bud');
  await t.app.ready();
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: A.slug });
  } finally {
    c.release();
  }
  id.logs = await idOf('soc-log-analysis');
  id.code = await idOf('secure-code-review');
  id.flags = await idOf('offline-ctf');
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

describe('security lab round trips', () => {
  it('stays inside the budgets', async () => {
    await run('GET rules', () => member.get('/ailab/security/rules'), 4);
    await run(
      'POST rules',
      () => member.post('/ailab/security/rules', { version: SECURITY_RULES_VERSION }),
      6,
    );
    await run('GET challenges', () => member.get('/ailab/security/challenges'), 4);
    for (const [name, c] of [
      ['logs', id.logs],
      ['code review', id.code],
      ['flags', id.flags],
    ] as const)
      await run(`GET challenge (${name})`, () => member.get(`/ailab/security/challenges/${c}`), 4);
    await run(
      'GET file',
      () => member.get(`/ailab/security/challenges/${id.logs}/files/auth.log`),
      4,
    );
    await run('GET zip', () => member.get(`/ailab/security/challenges/${id.logs}/files.zip`), 4);
    await run(
      'GET flags zip',
      () => member.get(`/ailab/security/challenges/${id.flags}/files.zip`),
      4,
    );
    await run(
      'POST attempt (logs)',
      () =>
        member.post(`/ailab/security/challenges/${id.logs}/attempts`, {
          answers: { ssh_account: 'x' },
          requestKey: 'budget-key-0001',
        }),
      5,
    );
    await run(
      'POST attempt (same key)',
      () =>
        member.post(`/ailab/security/challenges/${id.logs}/attempts`, {
          answers: { ssh_account: 'x' },
          requestKey: 'budget-key-0001',
        }),
      5,
    );
    const d = JSON.parse((await member.get(`/ailab/security/challenges/${id.code}`)).body);
    await run(
      'POST attempt (code review)',
      () =>
        member.post(`/ailab/security/challenges/${id.code}/attempts`, {
          answers: { [`${d.snippets[0].id}.class`]: 'xss' },
          requestKey: 'budget-key-0002',
        }),
      5,
    );
    await run(
      'GET my attempts',
      () => member.get(`/ailab/security/challenges/${id.logs}/attempts`),
      4,
    );
    await run(
      'POST flag (wrong)',
      () =>
        member.post(`/ailab/security/challenges/${id.flags}/flags/shift`, {
          flag: 'JCS{0000000000000000}',
        }),
      5,
    );
    await owner.query('UPDATE lms.ailab_flag_guesses SET wrong_count = 9');
    await run(
      'POST flag (wrong, locks)',
      () =>
        member.post(`/ailab/security/challenges/${id.flags}/flags/shift`, {
          flag: 'JCS{0000000000000000}',
        }),
      5,
    );
    await run(
      'POST flag (locked)',
      () =>
        member.post(`/ailab/security/challenges/${id.flags}/flags/shift`, {
          flag: 'JCS{0000000000000000}',
        }),
      6,
    );
    await run(
      'GET leaderboard (logs)',
      () => member.get(`/ailab/security/challenges/${id.logs}/leaderboard`),
      4,
    );
    await run(
      'GET leaderboard (flags)',
      () => member.get(`/ailab/security/challenges/${id.flags}/leaderboard`),
      4,
    );
    await run('GET manage list', () => admin.get('/ailab/manage/security/challenges'), 5);
    await run(
      'PATCH manage',
      () => admin.patch(`/ailab/manage/security/challenges/${id.logs}`, { attemptsCap: 6 }),
      8,
    );
    for (const c of [id.logs, id.code, id.flags])
      await run(
        'GET answer key (audited)',
        () =>
          admin.get(
            `/ailab/manage/security/challenges/${c}/members/${A.memberMembershipId}/answer-key`,
          ),
        6,
      );
    expect(over, over.join('\n')).toEqual([]);
  });
});
