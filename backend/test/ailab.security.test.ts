// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { SECURITY_RULES_VERSION } from '../src/contracts';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { type Json, loginAs, person } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { readZip } from './zip-read';

// AI Skills Lab part 4 (step 16): the Security Lab through the real routes and database (ADR 0035).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let adminA: TestClient;
let memberA: TestClient;
let adminB: TestClient;
let memberB: TestClient;
const ids = { logsA: '', codeA: '', flagsA: '', logsB: '' };

const body = (r: { body: string }): Json => JSON.parse(r.body);
const key = () => newId().replace(/-/g, '').slice(0, 24);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const challengeId = async (f: AuthFixture, k: string): Promise<string> =>
  (
    await owner.query(
      'SELECT id FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND key = $2',
      [f.tenantId, k],
    )
  ).rows[0].id;
const accept = (c: TestClient) =>
  c.post('/ailab/security/rules', { version: SECURITY_RULES_VERSION });
const setCaps = async (c: TestClient, caps: Json) => {
  expect((await c.patch('/ailab/settings', caps)).statusCode).toBe(200);
};
const keyOf = async (admin: TestClient, ch: string, membershipId: string) => {
  const r = await admin.get(
    `/ailab/manage/security/challenges/${ch}/members/${membershipId}/answer-key`,
  );
  expect(r.statusCode, r.body).toBe(200);
  return Object.fromEntries((body(r).questions as Json[]).map((q) => [q.id, q.expected as string]));
};
const submit = (c: TestClient, ch: string, answers: Record<string, string>, requestKey = key()) =>
  c.post(`/ailab/security/challenges/${ch}/attempts`, { answers, requestKey });
const guess = (c: TestClient, puzzle: string, flag: string, ch = ids.flagsA) =>
  c.post(`/ailab/security/challenges/${ch}/flags/${puzzle}`, { flag });

beforeAll(async () => {
  owner = testOwnerPool(8);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'sec-a');
  B = await createAuthFixture(owner, 'sec-b');
  await t.app.ready();
  for (const f of [A, B]) {
    const c = await owner.connect();
    try {
      await installAilabSample(c, { slug: f.slug });
    } finally {
      c.release();
    }
  }
  ids.logsA = await challengeId(A, 'soc-log-analysis');
  ids.codeA = await challengeId(A, 'secure-code-review');
  ids.flagsA = await challengeId(A, 'offline-ctf');
  ids.logsB = await challengeId(B, 'soc-log-analysis');
  [adminA, memberA, adminB, memberB] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, A.host, A.memberEmail),
    loginAs(t, B.host, B.adminEmail),
    loginAs(t, B.host, B.memberEmail),
  ]);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(async () => {
  t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null });
  for (const tb of [
    'ailab_flag_guesses',
    'ailab_security_attempts',
    'ailab_security_attempt_counters',
    'ailab_security_acks',
  ])
    await owner.query(`DELETE FROM lms.${tb}`);
  await owner.query(
    "UPDATE lms.ailab_security_challenges SET status = 'published', attempts_cap = 5",
  );
  for (const c of [adminA, adminB]) await setCaps(c, { enabled: true });
  for (const c of [memberA, memberB]) expect((await accept(c)).statusCode).toBe(200);
});

describe('the rules of engagement gate', () => {
  it('shows the current rules and accepts them once (idempotent, audited with ids only)', async () => {
    await owner.query('DELETE FROM lms.ailab_security_acks');
    const auditCount = async () =>
      Number(
        (
          await owner.query(
            "SELECT count(*)::int n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'ailab.security_rules_accepted'",
            [A.tenantId],
          )
        ).rows[0].n,
      );
    const audited = await auditCount();
    const before = body(await memberA.get('/ailab/security/rules'));
    expect(before).toMatchObject({
      version: SECURITY_RULES_VERSION,
      accepted: false,
      acceptedAt: null,
    });
    expect(before.points.join(' ')).toMatch(/never scan|Never scan/);
    const a = body(await accept(memberA));
    const b = body(await accept(memberA));
    expect(a.accepted).toBe(true);
    expect(b.acceptedAt).toBe(a.acceptedAt);
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_security_acks')).rows[0].n),
    ).toBe(1);
    expect((await auditCount()) - audited).toBe(1);
    const last = (
      await owner.query(
        "SELECT metadata FROM lms.audit_log WHERE tenant_id = $1 AND action = 'ailab.security_rules_accepted' ORDER BY created_at DESC LIMIT 1",
        [A.tenantId],
      )
    ).rows[0];
    expect(JSON.stringify(last.metadata)).toBe('{"version":1}');
  });
  it('an old version is refused', async () => {
    const r = await memberA.post('/ailab/security/rules', { version: SECURITY_RULES_VERSION + 1 });
    expect(r.statusCode).toBe(400);
    expect(body(r).error.code).toBe('rules_version_stale');
  });
  it('EVERY learner route says 403 security_rules_required until the member accepted, per member', async () => {
    await owner.query('DELETE FROM lms.ailab_security_acks');
    const c = ids.logsA;
    const calls = [
      memberA.get('/ailab/security/challenges'),
      memberA.get(`/ailab/security/challenges/${c}`),
      memberA.get(`/ailab/security/challenges/${c}/files.zip`),
      memberA.get(`/ailab/security/challenges/${c}/files/auth.log`),
      memberA.get(`/ailab/security/challenges/${c}/attempts`),
      memberA.get(`/ailab/security/challenges/${c}/leaderboard`),
      submit(memberA, c, { ssh_account: 'x' }),
      guess(memberA, 'shift', 'JCS{0000000000000000}', ids.flagsA),
    ];
    for (const r of await Promise.all(calls)) {
      expect(r.statusCode, r.body).toBe(403);
      expect(body(r).error.code).toBe('security_rules_required');
    }
    // one member accepting does not open the door for another
    await accept(memberA);
    expect((await memberA.get('/ailab/security/challenges')).statusCode).toBe(200);
    expect((await memberB.get('/ailab/security/challenges')).statusCode).toBe(403);
  });
  it('staff reach the staff routes without accepting; a learner cannot', async () => {
    await owner.query('DELETE FROM lms.ailab_security_acks');
    expect((await adminA.get('/ailab/manage/security/challenges')).statusCode).toBe(200);
    expect((await memberA.get('/ailab/manage/security/challenges')).statusCode).toBe(403);
    expect(
      (await memberA.patch(`/ailab/manage/security/challenges/${ids.logsA}`, { status: 'draft' }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await memberA.get(
          `/ailab/manage/security/challenges/${ids.logsA}/members/${A.adminMembershipId}/answer-key`,
        )
      ).statusCode,
    ).toBe(403);
  });
  it('the college switch off refuses the rules too', async () => {
    await setCaps(adminA, { enabled: false });
    expect((await memberA.get('/ailab/security/rules')).statusCode).toBe(403);
    expect((await memberA.get('/ailab/security/challenges')).statusCode).toBe(403);
  });
});

describe('SOC Log Analysis', () => {
  it('lists the three challenges and shows the logs challenge without any expected value', async () => {
    const list = body(await memberA.get('/ailab/security/challenges'));
    expect(list.items.map((i: Json) => i.kind).sort()).toEqual(['code_review', 'flags', 'logs']);
    const d = body(await memberA.get(`/ailab/security/challenges/${ids.logsA}`));
    expect(d.questions).toHaveLength(8);
    expect(d.files.map((f: Json) => f.name)).toEqual(['auth.log', 'access.log']);
    expect(d.snippets).toEqual([]);
    expect(d.puzzles).toEqual([]);
  });
  it('two members get different logs, the same member the same bytes with an ETag, a 304 on repeat', async () => {
    const other = await person(owner, t, A, 'Second Security Learner');
    await accept(other.client);
    const f1 = await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/auth.log`);
    const f2 = await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/auth.log`);
    const f3 = await other.client.get(`/ailab/security/challenges/${ids.logsA}/files/auth.log`);
    expect(f1.body).toBe(f2.body);
    expect(f1.body).not.toBe(f3.body);
    expect(f1.headers['content-disposition']).toMatch(/^attachment/);
    expect(f1.headers['cache-control']).toMatch(/no-store/);
    const again = await memberA.request(
      'GET',
      `/ailab/security/challenges/${ids.logsA}/files/auth.log`,
      {
        headers: { 'if-none-match': f1.headers.etag as string },
      },
    );
    expect(again.statusCode).toBe(304);
    expect(
      (await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/nothing.log`)).statusCode,
    ).toBe(404);
  });
  it('the ZIP matches the single files byte for byte', async () => {
    const z = await memberA.request('GET', `/ailab/security/challenges/${ids.logsA}/files.zip`, {});
    expect(z.statusCode).toBe(200);
    const files = readZip(Buffer.from(z.rawPayload));
    for (const n of ['auth.log', 'access.log']) {
      const one = await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/${n}`);
      const hit = Object.entries(files).find(([k]) => k.endsWith(n));
      expect(sha(hit![1])).toBe(sha(one.rawPayload));
    }
  });
  it('the logs hold only reserved documentation addresses', async () => {
    for (const n of ['auth.log', 'access.log']) {
      const text = (await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/${n}`)).body;
      for (const ip of new Set(text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g))) {
        expect(ip).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\./);
      }
    }
  });
  it('the staff key scores 100; a part-right set scores per question; partial and full answers; no expected value in any learner response', async () => {
    const k = await keyOf(adminA, ids.logsA, A.memberMembershipId);
    const full = await submit(memberA, ids.logsA, k);
    expect(full.statusCode, full.body).toBe(200);
    expect(body(full).attempt).toMatchObject({ score: 100, correct: 8, total: 8, perfect: true });
    const partial = body(
      await submit(memberA, ids.logsA, {
        ssh_attacker_ip: k.ssh_attacker_ip!,
        ssh_account: 'nobody',
      }),
    );
    expect(partial.attempt.results.filter((r: Json) => r.correct).map((r: Json) => r.id)).toEqual([
      'ssh_attacker_ip',
    ]);
    expect(partial.attempt.score).toBe(13);
    // no response of a learner route contains an expected value
    const seen = [
      (await memberA.get(`/ailab/security/challenges/${ids.logsA}`)).body,
      (await memberA.get(`/ailab/security/challenges/${ids.logsA}/attempts`)).body,
      (await memberA.get('/ailab/security/challenges')).body,
      (await memberA.get(`/ailab/security/challenges/${ids.logsA}/leaderboard`)).body,
      full.body,
      JSON.stringify(partial),
    ].join('\n');
    for (const id of [
      'ssh_attacker_ip',
      'ssh_login_time',
      'ssh_account',
      'web_attacker_ip',
      'web_top_path',
    ])
      expect(seen, id).not.toContain(`"${k[id]}"`);
    expect(seen).not.toContain(k.ssh_attacker_ip!);
    expect(seen).not.toContain(k.web_attacker_ip!);
  });
  it('rejects unknown questions, empty bodies and over-long answers', async () => {
    expect((await submit(memberA, ids.logsA, { nope: '1' })).statusCode).toBe(400);
    expect((await submit(memberA, ids.logsA, {})).statusCode).toBe(400);
    expect((await submit(memberA, ids.logsA, { ssh_account: 'x'.repeat(201) })).statusCode).toBe(
      400,
    );
  });
  it('the cap is exact: 20 concurrent attempts record exactly 5', async () => {
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        submit(memberA, ids.logsA, { ssh_failed_before: String(i) }),
      ),
    );
    expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(5);
    expect(rs.filter((r) => r.statusCode === 409)).toHaveLength(15);
    expect(body(rs.find((r) => r.statusCode === 409)!).error.code).toBe('attempts_exhausted');
    expect(
      Number(
        (await owner.query('SELECT count(*)::int n FROM lms.ailab_security_attempts')).rows[0].n,
      ),
    ).toBe(5);
    expect(
      (await owner.query('SELECT used FROM lms.ailab_security_attempt_counters')).rows[0].used,
    ).toBe(5);
  });
  it('a repeated requestKey is ONE attempt and costs nothing more, also when sent at once', async () => {
    const rk = key();
    const rs = await Promise.all(
      [1, 2, 3].map(() => submit(memberA, ids.logsA, { ssh_account: 'x' }, rk)),
    );
    expect(rs.every((r) => r.statusCode === 200)).toBe(true);
    expect(new Set(rs.map((r) => body(r).attempt.id)).size).toBe(1);
    expect(
      (await owner.query('SELECT used FROM lms.ailab_security_attempt_counters')).rows[0].used,
    ).toBe(1);
    expect(body(await submit(memberA, ids.logsA, { ssh_account: 'x' }, rk)).replayed).toBe(true);
  });
  it('attempts record the definition and seed versions, and are immutable for the app role', async () => {
    await submit(memberA, ids.logsA, { ssh_account: 'x' });
    expect(
      (
        await owner.query(
          'SELECT definition_version, seed_version FROM lms.ailab_security_attempts',
        )
      ).rows[0],
    ).toEqual({
      definition_version: 1,
      seed_version: 1,
    });
    const app = (await import('./support')).testAppPool?.() ?? null;
    if (!app) return;
    await expect(app.query('UPDATE lms.ailab_security_attempts SET score = 100')).rejects.toThrow();
    await app.end();
  });
  it('a draft is invisible to a learner; an archived challenge accepts nothing more', async () => {
    await adminA.patch(`/ailab/manage/security/challenges/${ids.logsA}`, { status: 'draft' });
    expect(body(await memberA.get('/ailab/security/challenges')).items).toHaveLength(2);
    expect((await memberA.get(`/ailab/security/challenges/${ids.logsA}`)).statusCode).toBe(404);
    await adminA.patch(`/ailab/manage/security/challenges/${ids.logsA}`, { status: 'archived' });
    expect((await submit(memberA, ids.logsA, { ssh_account: 'x' })).statusCode).toBe(404);
  });
});

describe('Secure Code Review', () => {
  const paperOf = async (c: TestClient, ch: string) =>
    body(await c.get(`/ailab/security/challenges/${ch}`));
  it('sends five snippets as plain text with four options each and no answer, class or explanation', async () => {
    const d = await paperOf(memberA, ids.codeA);
    expect(d.snippets).toHaveLength(5);
    expect(d.classes.map((c: Json) => c.id)).toContain('sqli');
    for (const s of d.snippets) {
      expect(s.options).toHaveLength(4);
      expect(s.explanation).toBeNull();
      expect(s.code.length).toBeGreaterThan(2);
    }
    const raw = JSON.stringify(d);
    expect(raw).not.toContain('vulnerable');
    expect(raw).not.toContain('correct');
  });
  it('two members get different papers; the same member the same paper', async () => {
    const other = await person(owner, t, A, 'Code Review Peer');
    await accept(other.client);
    const a1 = JSON.stringify((await paperOf(memberA, ids.codeA)).snippets);
    const a2 = JSON.stringify((await paperOf(memberA, ids.codeA)).snippets);
    expect(a1).toBe(a2);
    // five of eight in a seeded order and option order: two members almost surely differ; try a few peers until they do
    let different = JSON.stringify((await paperOf(other.client, ids.codeA)).snippets) !== a1;
    for (let i = 0; i < 3 && !different; i++) {
      const p = await person(owner, t, A, `Code Review Peer ${i}`);
      await accept(p.client);
      different = JSON.stringify((await paperOf(p.client, ids.codeA)).snippets) !== a1;
    }
    expect(different).toBe(true);
  });
  it('scores lines, class and fix separately; reveals an explanation only for a fully solved snippet; the full key scores 100', async () => {
    const d = await paperOf(memberA, ids.codeA);
    const k = await keyOf(adminA, ids.codeA, A.memberMembershipId);
    const s0 = d.snippets[0].id as string;
    const s1 = d.snippets[1].id as string;
    // snippet 0 fully right; snippet 1 only the class
    const first = body(
      await submit(memberA, ids.codeA, {
        [`${s0}.lines`]: k[`${s0}.lines`]!,
        [`${s0}.class`]: k[`${s0}.class`]!,
        [`${s0}.fix`]: k[`${s0}.fix`]!,
        [`${s1}.class`]: k[`${s1}.class`]!,
        [`${s1}.lines`]: '99',
      }),
    );
    expect(first.attempt.correct).toBe(4);
    expect(first.attempt.total).toBe(15);
    expect(first.explanations.map((e: Json) => e.snippetId)).toEqual([s0]);
    const after = await paperOf(memberA, ids.codeA);
    expect(after.snippets.find((s: Json) => s.id === s0).explanation).toBeTruthy();
    expect(after.snippets.find((s: Json) => s.id === s1).explanation).toBeNull();
    const perfect = body(await submit(memberA, ids.codeA, k));
    expect(perfect.attempt).toMatchObject({ score: 100, perfect: true, correct: 15 });
    expect(perfect.explanations).toHaveLength(5);
    // the lines answer accepts commas and spaces in any order
    const fix = await submit(memberA, ids.codeA, {
      [`${s0}.lines`]: ` ${k[`${s0}.lines`]!.split(',').reverse().join(' , ')} `,
    });
    expect(body(fix).attempt.results.find((r: Json) => r.id === `${s0}.lines`).correct).toBe(true);
  });
  it('when the attempts are used up every explanation is shown', async () => {
    await adminA.patch(`/ailab/manage/security/challenges/${ids.codeA}`, { attemptsCap: 1 });
    const d = await paperOf(memberA, ids.codeA);
    const last = body(await submit(memberA, ids.codeA, { [`${d.snippets[0].id}.class`]: 'xss' }));
    expect(last.attemptsLeft).toBe(0);
    expect(last.explanations).toHaveLength(5);
    expect((await paperOf(memberA, ids.codeA)).snippets.every((s: Json) => s.explanation)).toBe(
      true,
    );
  });
  it('the cap is exact for code review too', async () => {
    const d = await paperOf(memberA, ids.codeA);
    const own = d.snippets[0].id as string;
    const rs2 = await Promise.all(
      Array.from({ length: 20 }, () => submit(memberA, ids.codeA, { [`${own}.class`]: 'xss' })),
    );
    expect(rs2.filter((r) => r.statusCode === 200)).toHaveLength(5);
    expect(rs2.filter((r) => r.statusCode === 409)).toHaveLength(15);
  });
  it('an answer about a snippet that is not in my paper is refused', async () => {
    const d = await paperOf(memberA, ids.codeA);
    const mine = new Set(d.snippets.map((s: Json) => s.id));
    const notMine = [
      'py_sqli',
      'sql_dynamic',
      'js_xss',
      'php_xss',
      'py_traversal',
      'py_command',
      'js_secret',
      'py_hash',
    ].find((x) => !mine.has(x))!;
    expect((await submit(memberA, ids.codeA, { [`${notMine}.class`]: 'sqli' })).statusCode).toBe(
      400,
    );
  });
  it('flags have no answer form', async () => {
    const r = await submit(memberA, ids.flagsA, { shift: 'x' });
    expect(r.statusCode).toBe(400);
  });
});

describe('Capture the Flag (offline)', () => {
  const flagsOf = async () => keyOf(adminA, ids.flagsA, A.memberMembershipId);
  it("shows four puzzles with their files and no flag, and downloads the member's files", async () => {
    const d = body(await memberA.get(`/ailab/security/challenges/${ids.flagsA}`));
    expect(d.puzzles.map((p: Json) => p.id)).toEqual(['shift', 'layers', 'xor', 'md5']);
    expect(
      d.puzzles.every(
        (p: Json) => p.solved === false && p.lockedUntil === null && p.guessesLeft === 10,
      ),
    ).toBe(true);
    expect(d.files.map((f: Json) => f.name)).toEqual([
      'shift.txt',
      'layers.txt',
      'xor.hex',
      'vault.txt',
      'wordlist.txt',
    ]);
    expect(JSON.stringify(d)).not.toMatch(/JCS\{[0-9a-f]{16}\}/);
    const f = await memberA.get(`/ailab/security/challenges/${ids.flagsA}/files/xor.hex`);
    expect(f.statusCode).toBe(200);
    expect(f.body).toMatch(/^[0-9a-f]+\n$/);
    const z = await memberA.request(
      'GET',
      `/ailab/security/challenges/${ids.flagsA}/files.zip`,
      {},
    );
    expect(Object.keys(readZip(Buffer.from(z.rawPayload))).length).toBe(5);
  });
  it('a wrong flag, then the right flag; a second correct one says already solved', async () => {
    const k = await flagsOf();
    const wrong = body(await guess(memberA, 'shift', 'JCS{0000000000000000}'));
    expect(wrong).toMatchObject({ status: 'wrong', guessesLeft: 9 });
    expect(wrong.message).toMatch(/not the flag/);
    const right = body(await guess(memberA, 'shift', ` ${k.shift} `));
    expect(right).toMatchObject({ status: 'correct' });
    expect(body(await guess(memberA, 'shift', k.shift!)).status).toBe('already_solved');
    const d = body(await memberA.get(`/ailab/security/challenges/${ids.flagsA}`));
    expect(d.puzzles.find((p: Json) => p.id === 'shift').solved).toBe(true);
    expect(d.bestScore).toBe(25);
    expect(
      body(await memberA.get('/ailab/security/challenges')).items.find(
        (i: Json) => i.kind === 'flags',
      ).bestScore,
    ).toBe(25);
  });
  it("another puzzle's flag does not solve this puzzle, nor does a classmate's", async () => {
    const k = await flagsOf();
    expect(body(await guess(memberA, 'xor', k.shift!)).status).toBe('wrong');
    const other = await person(owner, t, A, 'Flag Classmate');
    await accept(other.client);
    const theirs = await keyOf(adminA, ids.flagsA, other.membershipId);
    expect(theirs.shift).not.toBe(k.shift);
    expect(body(await guess(memberA, 'shift', theirs.shift!)).status).toBe('wrong');
  });
  it('ten wrong guesses lock the puzzle for fifteen minutes, in plain words; the right flag is refused while locked; other puzzles stay open', async () => {
    const k = await flagsOf();
    const statuses: string[] = [];
    let last: Json = {};
    for (let i = 0; i < 12; i++) {
      last = body(await guess(memberA, 'xor', `JCS{${String(i).padStart(16, '0')}}`));
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 9)).toEqual(Array(9).fill('wrong'));
    expect(statuses.slice(9)).toEqual(['locked', 'locked', 'locked']);
    expect(last.message).toMatch(/locked after 10 wrong guesses/);
    expect(body(await guess(memberA, 'xor', k.xor!)).status).toBe('locked');
    const d = body(await memberA.get(`/ailab/security/challenges/${ids.flagsA}`));
    const xor = d.puzzles.find((p: Json) => p.id === 'xor');
    expect(xor.guessesLeft).toBe(0);
    const ms = new Date(xor.lockedUntil).getTime() - Date.now();
    expect(ms).toBeGreaterThan(14 * 60_000);
    expect(ms).toBeLessThanOrEqual(15 * 60_000 + 5_000);
    expect(body(await guess(memberA, 'shift', k.shift!)).status).toBe('correct');
    // after the lock ends the count starts again
    await owner.query(
      "UPDATE lms.ailab_flag_guesses SET locked_until = now() - interval '1 minute' WHERE puzzle_id = 'xor'",
    );
    expect(body(await guess(memberA, 'xor', 'JCS{1111111111111111}')).guessesLeft).toBe(9);
    expect(body(await guess(memberA, 'xor', k.xor!)).status).toBe('correct');
  });
  it('the lock is exact under a race: 25 simultaneous wrong guesses count exactly ten', async () => {
    const rs = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        guess(memberA, 'layers', `JCS{${String(i).padStart(16, '0')}}`),
      ),
    );
    expect(rs.every((r) => r.statusCode === 200)).toBe(true);
    const statuses = rs.map((r) => body(r).status);
    expect(statuses.filter((s) => s === 'wrong')).toHaveLength(9);
    expect(statuses.filter((s) => s === 'locked')).toHaveLength(16);
    const row = (
      await owner.query(
        "SELECT wrong_count, locked_until FROM lms.ailab_flag_guesses WHERE puzzle_id = 'layers'",
      )
    ).rows[0];
    expect(row.wrong_count).toBe(0);
    expect(row.locked_until).not.toBeNull();
  });
  it('a simultaneous correct flag and wrong guesses never lose the solve', async () => {
    const k = await flagsOf();
    const rs = await Promise.all([
      ...Array.from({ length: 5 }, (_, i) =>
        guess(memberA, 'md5', `JCS{${String(i).padStart(16, '0')}}`),
      ),
      guess(memberA, 'md5', k.md5!),
    ]);
    expect(rs.every((r) => r.statusCode === 200)).toBe(true);
    expect(
      (await owner.query("SELECT solved_at FROM lms.ailab_flag_guesses WHERE puzzle_id = 'md5'"))
        .rows[0].solved_at,
    ).not.toBeNull();
  });
  it('an unknown puzzle is 404, a puzzle guess on a log challenge is 404, a draft refuses guesses', async () => {
    expect((await guess(memberA, 'nothing', 'JCS{0}')).statusCode).toBe(404);
    expect((await guess(memberA, 'shift', 'JCS{0}', ids.logsA)).statusCode).toBe(404);
    await adminA.patch(`/ailab/manage/security/challenges/${ids.flagsA}`, { status: 'draft' });
    expect((await guess(memberA, 'shift', 'JCS{0}')).statusCode).toBe(404);
  });
  it('an over-long or empty flag is refused before anything is counted', async () => {
    expect((await guess(memberA, 'shift', 'x'.repeat(81))).statusCode).toBe(400);
    expect((await guess(memberA, 'shift', '')).statusCode).toBe(400);
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_flag_guesses')).rows[0].n),
    ).toBe(0);
  });
  it('the flag of another member appears in no response of mine', async () => {
    const other = await person(owner, t, A, 'Flag Leak Check');
    await accept(other.client);
    const theirs = await keyOf(adminA, ids.flagsA, other.membershipId);
    const seen: string[] = [];
    for (const p of ['shift', 'layers', 'xor', 'md5'])
      seen.push((await guess(memberA, p, 'JCS{0000000000000000}')).body);
    seen.push((await memberA.get(`/ailab/security/challenges/${ids.flagsA}`)).body);
    seen.push((await memberA.get(`/ailab/security/challenges/${ids.flagsA}/leaderboard`)).body);
    for (const f of Object.values(theirs)) expect(seen.join('\n')).not.toContain(f);
  });
});

describe('the leaderboard', () => {
  it('ranks logs by best score and flags by solved puzzles; others appear as Learner n unless they chose a name', async () => {
    const k = await keyOf(adminA, ids.logsA, A.memberMembershipId);
    await submit(memberA, ids.logsA, k);
    const other = await person(owner, t, A, 'Board Rival');
    await accept(other.client);
    await submit(other.client, ids.logsA, { ssh_account: 'zzz' });
    const board = body(await memberA.get(`/ailab/security/challenges/${ids.logsA}/leaderboard`));
    expect(board.total).toBe(2);
    expect(board.items[0]).toMatchObject({ rank: 1, score: 100, me: true });
    expect(board.items[1].name).toBe('Learner 2');
    expect(board.mine).toEqual({ rank: 1, score: 100 });
    const fk = await keyOf(adminA, ids.flagsA, A.memberMembershipId);
    await guess(memberA, 'shift', fk.shift!);
    await guess(memberA, 'xor', fk.xor!);
    const fb = body(await memberA.get(`/ailab/security/challenges/${ids.flagsA}/leaderboard`));
    expect(fb.items).toHaveLength(1);
    expect(fb.items[0]).toMatchObject({ rank: 1, score: 50, me: true });
  });
});

describe('the staff side and its audit', () => {
  it('the answer-key lookup writes an audit row with ids only, for every kind', async () => {
    const count = async () =>
      (
        await owner.query(
          "SELECT metadata FROM lms.audit_log WHERE tenant_id = $1 AND action = 'ailab.answer_key_viewed' ORDER BY created_at",
          [A.tenantId],
        )
      ).rows.filter((r) => [ids.logsA, ids.codeA, ids.flagsA].includes(r.metadata.challengeId));
    const before = (await count()).length;
    for (const c of [ids.logsA, ids.codeA, ids.flagsA])
      await keyOf(adminA, c, A.memberMembershipId);
    const rows = (await count()).slice(before);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(Object.keys(r.metadata).sort()).toEqual(['challengeId', 'memberId']);
      expect(JSON.stringify(r.metadata)).not.toMatch(/JCS\{/);
    }
  });
  it('a member that is not in the college, or a challenge of another college, is 404', async () => {
    expect(
      (
        await adminA.get(
          `/ailab/manage/security/challenges/${ids.logsA}/members/${newId()}/answer-key`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await adminA.get(
          `/ailab/manage/security/challenges/${ids.logsB}/members/${A.memberMembershipId}/answer-key`,
        )
      ).statusCode,
    ).toBe(404);
  });
  it('edits title, brief, cap and status; installing twice is a conflict; lists what is available', async () => {
    const r = body(
      await adminA.patch(`/ailab/manage/security/challenges/${ids.logsA}`, {
        title: 'SOC night shift',
        attemptsCap: 3,
      }),
    );
    expect(r).toMatchObject({
      title: 'SOC night shift',
      attemptsCap: 3,
      kind: 'logs',
      definitionVersion: 1,
    });
    expect(
      (await adminA.post('/ailab/manage/security/challenges', { key: 'soc-log-analysis' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await adminA.post('/ailab/manage/security/challenges', { key: 'no-such-challenge' }))
        .statusCode,
    ).toBe(404);
    const list = body(await adminA.get('/ailab/manage/security/challenges'));
    expect(list.items).toHaveLength(3);
    expect(list.available).toEqual([]);
    await owner.query(
      'DELETE FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND key = $2',
      [A.tenantId, 'offline-ctf'],
    );
    expect(
      body(await adminA.get('/ailab/manage/security/challenges')).available.map((a: Json) => a.key),
    ).toEqual(['offline-ctf']);
    expect(
      (await adminA.post('/ailab/manage/security/challenges', { key: 'offline-ctf' })).statusCode,
    ).toBe(201);
    ids.flagsA = await challengeId(A, 'offline-ctf');
    await owner.query("UPDATE lms.ailab_security_challenges SET status = 'published'");
  });
});

describe('tenant isolation', () => {
  it("college B cannot see, download, attempt or edit college A's challenge, and each leaderboard holds only its own people", async () => {
    for (const path of [
      `/ailab/security/challenges/${ids.logsA}`,
      `/ailab/security/challenges/${ids.logsA}/files.zip`,
      `/ailab/security/challenges/${ids.logsA}/attempts`,
      `/ailab/security/challenges/${ids.logsA}/leaderboard`,
    ]) {
      expect((await memberB.get(path)).statusCode, path).toBe(404);
    }
    expect((await submit(memberB, ids.logsA, { ssh_account: 'x' })).statusCode).toBe(404);
    expect((await guess(memberB, 'shift', 'JCS{0}', ids.flagsA)).statusCode).toBe(404);
    expect(
      (await adminB.patch(`/ailab/manage/security/challenges/${ids.logsA}`, { status: 'archived' }))
        .statusCode,
    ).toBe(404);
    await submit(memberA, ids.logsA, { ssh_account: 'x' });
    await submit(memberB, ids.logsB, { ssh_account: 'x' });
    expect(
      body(await memberB.get(`/ailab/security/challenges/${ids.logsB}/leaderboard`)).total,
    ).toBe(1);
    // the same member position in another college has other logs
    const a = (await memberA.get(`/ailab/security/challenges/${ids.logsA}/files/auth.log`)).body;
    const b = (await memberB.get(`/ailab/security/challenges/${ids.logsB}/files/auth.log`)).body;
    expect(a).not.toBe(b);
  });
});

describe('privacy', () => {
  it("erasing a member deletes their attempts, counters, guesses and acceptance, nobody else's", async () => {
    const m = await person(owner, t, A, 'Erased Security Learner');
    await accept(m.client);
    await submit(m.client, ids.logsA, { ssh_account: 'mine' });
    await guess(m.client, 'shift', 'JCS{0000000000000000}');
    await submit(memberA, ids.logsA, { ssh_account: 'theirs' });
    await guess(memberA, 'shift', 'JCS{0000000000000000}');
    const requested = (
      await owner.query(
        "SELECT lms.privacy_erasure_request($1, $2, NULL, '2026-03-10T09:00:00Z'::timestamptz) AS r",
        [A.tenantId, m.userId],
      )
    ).rows[0].r;
    const reqId = requested.request.id as string;
    await owner.query(
      "SELECT lms.privacy_erasure_decide($1, $2, $3, 'approve', '2026-03-11T09:00:00Z'::timestamptz, NULL)",
      [A.tenantId, reqId, A.adminUserId],
    );
    const done = (
      await owner.query(
        "SELECT lms.privacy_erasure_execute($1, $2, '2026-03-18T09:00:00Z'::timestamptz, $3, decode(repeat('ab', 32), 'hex'), 'k1') AS r",
        [A.tenantId, reqId, m.email],
      )
    ).rows[0].r;
    expect(done.result).toBe('ok');
    const n = async (table: string, member: string) =>
      Number(
        (
          await owner.query(`SELECT count(*)::int n FROM lms.${table} WHERE membership_id = $1`, [
            member,
          ])
        ).rows[0].n,
      );
    for (const tb of [
      'ailab_security_attempts',
      'ailab_security_attempt_counters',
      'ailab_flag_guesses',
      'ailab_security_acks',
    ])
      expect(await n(tb, m.membershipId), tb).toBe(0);
    for (const tb of ['ailab_security_attempts', 'ailab_flag_guesses', 'ailab_security_acks'])
      expect(await n(tb, A.memberMembershipId), tb).toBe(1);
  }, 120_000);
  it("the person's data export holds their attempts, guess counts (never a flag) and acceptance", async () => {
    await submit(memberA, ids.logsA, { ssh_account: 'sentinel-answer' });
    await guess(memberA, 'shift', 'JCS{0000000000000000}');
    const exportId = newId();
    await owner.query(
      `INSERT INTO lms.data_exports (id, tenant_id, user_id, status, requested_at, expires_at)
       SELECT $3, $1, tm.user_id, 'building', now(), now() + interval '7 days' FROM lms.tenant_memberships tm WHERE tm.id = $2`,
      [A.tenantId, A.memberMembershipId, exportId],
    );
    const doc = (
      await owner.query('SELECT lms.privacy_export_collect_ailab($1, $2) AS d', [
        A.tenantId,
        exportId,
      ])
    ).rows[0].d;
    await owner.query('DELETE FROM lms.data_exports WHERE id = $1', [exportId]);
    expect(JSON.stringify(doc.aiLabSecurityAttempts)).toContain('sentinel-answer');
    expect(doc.aiLabFlagGuesses[0]).toMatchObject({ puzzle: 'shift', wrongGuesses: 1 });
    expect(JSON.stringify(doc.aiLabFlagGuesses)).not.toMatch(/JCS\{/);
    expect(doc.aiLabSecurityRules).toHaveLength(1);
  });
});
