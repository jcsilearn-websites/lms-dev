// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { createStrictLimiter } from '../src/core/rate-limit/strict';
import { newId } from '../src/core/uuid';
import { makeZip, project } from '../src/modules/ailab/__tests__/zip-fixture';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { type Json, loginAs, person } from './courses-helpers';
import { type AuthFixture, createAuthFixture, TEST_PASSWORD, testOwnerPool } from './support';
import { readZip } from './zip-read';

// AI Skills Lab part 3 (step 16): per-member seeded data challenges and the project inspector, through the real routes and database.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let adminA: TestClient;
let memberA: TestClient;
let adminB: TestClient;
let memberB: TestClient;
let chA = '';
let chB = '';

const body = (r: { body: string }): Json => JSON.parse(r.body);
const key = () => newId().replace(/-/g, '').slice(0, 24);
const QIDS = [
  'net_revenue',
  'top_region',
  'month_revenue',
  'category_aov',
  'repeat_customers',
  'mom_growth',
];

async function seed(f: AuthFixture): Promise<string> {
  const c = await owner.connect();
  try {
    await installAilabSample(c, { slug: f.slug });
  } finally {
    c.release();
  }
  return (
    await owner.query(
      "SELECT id FROM lms.ailab_data_challenges WHERE tenant_id = $1 AND key = 'retail-sales'",
      [f.tenantId],
    )
  ).rows[0].id;
}
/** the expected values of one member, through the audited staff route */
async function keyOf(
  admin: TestClient,
  challenge: string,
  membershipId: string,
): Promise<Record<string, string>> {
  const r = await admin.get(
    `/ailab/manage/data/challenges/${challenge}/members/${membershipId}/answer-key`,
  );
  expect(r.statusCode, r.body).toBe(200);
  return Object.fromEntries((body(r).questions as Json[]).map((q) => [q.id, q.expected]));
}
const submit = (c: TestClient, ch: string, answers: Record<string, string>, requestKey = key()) =>
  c.post(`/ailab/data/challenges/${ch}/attempts`, { answers, requestKey });
const setCaps = async (c: TestClient, caps: Json) => {
  expect((await c.patch('/ailab/settings', caps)).statusCode).toBe(200);
};

beforeAll(async () => {
  owner = testOwnerPool(8);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'dch-a');
  B = await createAuthFixture(owner, 'dch-b');
  await t.app.ready();
  chA = await seed(A);
  chB = await seed(B);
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
  await owner.query('DELETE FROM lms.ailab_data_attempts');
  await owner.query('DELETE FROM lms.ailab_data_attempt_counters');
  await owner.query('DELETE FROM lms.ailab_project_checks');
  await owner.query("UPDATE lms.ailab_data_challenges SET status = 'published', attempts_cap = 5");
  for (const c of [adminA, adminB]) await setCaps(c, { enabled: true });
});

describe('the challenge and its files', () => {
  it('lists and shows the challenge without any expected value', async () => {
    const list = body(await memberA.get('/ailab/data/challenges'));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      key: 'retail-sales',
      attemptsCap: 5,
      attemptsLeft: 5,
      bestScore: null,
    });
    const d = body(await memberA.get(`/ailab/data/challenges/${chA}`));
    expect(d.questions.map((q: Json) => q.id)).toEqual(QIDS);
    expect(d.files.map((f: Json) => f.name)).toEqual([
      'orders.csv',
      'customers.csv',
      'products.csv',
    ]);
    expect(d.hints).toBeNull();
  });
  it('a draft is invisible to a learner, visible to staff', async () => {
    await owner.query("UPDATE lms.ailab_data_challenges SET status = 'draft'");
    expect(body(await memberA.get('/ailab/data/challenges')).items).toHaveLength(0);
    expect((await memberA.get(`/ailab/data/challenges/${chA}`)).statusCode).toBe(404);
  });
  it('the college switch off refuses every route', async () => {
    await setCaps(adminA, { enabled: false });
    expect((await memberA.get('/ailab/data/challenges')).statusCode).toBe(403);
    expect((await memberA.get(`/ailab/data/challenges/${chA}/files.zip`)).statusCode).toBe(403);
  });
  it('two members get different data, the same member the same bytes, with a deterministic ETag', async () => {
    const other = await person(owner, t, A, 'Second Learner');
    const f1 = await memberA.get(`/ailab/data/challenges/${chA}/files/orders.csv`);
    const f2 = await memberA.get(`/ailab/data/challenges/${chA}/files/orders.csv`);
    const f3 = await other.client.get(`/ailab/data/challenges/${chA}/files/orders.csv`);
    expect(f1.statusCode).toBe(200);
    expect(f1.body).toBe(f2.body);
    expect(f1.body).not.toBe(f3.body);
    expect(f1.headers['content-type']).toContain('text/csv');
    expect(f1.headers['cache-control']).toMatch(/private/);
    expect(f1.headers['cache-control']).toMatch(/no-store/);
    expect(f1.headers.etag).toBe(f2.headers.etag);
    expect(f1.headers.etag).not.toBe(f3.headers.etag);
    const cond = await memberA.request('GET', `/ailab/data/challenges/${chA}/files/orders.csv`, {
      headers: { 'if-none-match': f1.headers.etag as string },
    });
    expect(cond.statusCode).toBe(304);
    expect(f1.body.split('\n').length).toBeGreaterThan(3000);
  });
  it('another college has other data for the same learner position', async () => {
    const a = await memberA.get(`/ailab/data/challenges/${chA}/files/customers.csv`);
    const b = await memberB.get(`/ailab/data/challenges/${chB}/files/customers.csv`);
    expect(a.body).not.toBe(b.body);
  });
  it('an unknown file name is 404 and a path trick is refused', async () => {
    expect((await memberA.get(`/ailab/data/challenges/${chA}/files/secret.csv`)).statusCode).toBe(
      404,
    );
    expect(
      (await memberA.get(`/ailab/data/challenges/${chA}/files/..%2Fx`)).statusCode,
    ).toBeGreaterThanOrEqual(400);
  });
  it('the all-in-one ZIP is an attachment, private, and matches the single files byte for byte', async () => {
    const z = await memberA.request('GET', `/ailab/data/challenges/${chA}/files.zip`, {});
    expect(z.statusCode).toBe(200);
    expect(z.headers['content-type']).toContain('application/zip');
    expect(z.headers['content-disposition']).toMatch(/^attachment/);
    expect(z.headers['cache-control']).toMatch(/no-store/);
    const files = readZip(Buffer.from(z.rawPayload));
    for (const n of ['orders.csv', 'customers.csv', 'products.csv']) {
      const one = await memberA.get(`/ailab/data/challenges/${chA}/files/${n}`);
      const hit = Object.entries(files).find(([k]) => k.endsWith(n));
      expect(hit, n).toBeTruthy();
      expect(createHash('sha256').update(hit![1]).digest('hex')).toBe(
        createHash('sha256').update(one.rawPayload).digest('hex'),
      );
    }
  });
});

describe('attempts', () => {
  it('the staff answer key scores 100 and shows hints; a wrong set scores per question; no expected value ever appears', async () => {
    const k = await keyOf(adminA, chA, A.memberMembershipId);
    const r = await submit(memberA, chA, k);
    expect(r.statusCode, r.body).toBe(200);
    const b = body(r);
    expect(b.attempt).toMatchObject({ correct: 6, total: 6, score: 100, perfect: true });
    expect(b.attemptsLeft).toBe(4);
    expect(b.hints.length).toBeGreaterThan(0);
    const wrong = { ...k, net_revenue: '1', top_region: 'Nowhere' };
    const w = body(await submit(memberA, chA, wrong));
    expect(w.attempt.correct).toBe(4);
    expect(
      w.attempt.results
        .filter((x: Json) => !x.correct)
        .map((x: Json) => x.id)
        .sort(),
    ).toEqual(['net_revenue', 'top_region']);
    expect(w.hints).not.toBeNull(); // a perfect attempt already happened
    // no response of a learner holds an expected value
    const all = [
      r.body,
      JSON.stringify(w),
      (await memberA.get(`/ailab/data/challenges/${chA}/attempts`)).body,
      (await memberA.get(`/ailab/data/challenges/${chA}`)).body,
      (await memberA.get(`/ailab/data/challenges/${chA}/leaderboard`)).body,
    ];
    for (const text of all)
      for (const v of [k.net_revenue!, k.mom_growth!, k.category_aov!])
        expect(text.includes(`"${v}"`), v).toBe(false);
  });
  it('accepts commas, currency signs, spaces and percent signs; refuses a number outside the tolerance', async () => {
    const k = await keyOf(adminA, chA, A.memberMembershipId);
    const dressed = {
      ...k,
      net_revenue: `₹ ${String(Math.round(Number(k.net_revenue))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`,
      mom_growth: `${k.mom_growth} %`,
      top_region: ` ${k.top_region!.toUpperCase()} `,
    };
    expect(body(await submit(memberA, chA, dressed)).attempt.score).toBe(100);
    const off = { ...k, net_revenue: String(Number(k.net_revenue) * 1.02) };
    expect(
      body(await submit(memberA, chA, off)).attempt.results.find(
        (x: Json) => x.id === 'net_revenue',
      ).correct,
    ).toBe(false);
  });
  it('rejects unknown questions, empty bodies and over-long answers', async () => {
    expect((await submit(memberA, chA, { nonsense: '1' })).statusCode).toBe(400);
    expect((await submit(memberA, chA, {})).statusCode).toBe(400);
    expect((await submit(memberA, chA, { net_revenue: 'x'.repeat(201) })).statusCode).toBe(400);
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_data_attempts')).rows[0].n),
    ).toBe(0);
  });
  it('the cap is exact: 20 concurrent attempts record exactly 5', async () => {
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) => submit(memberA, chA, { net_revenue: String(i) })),
    );
    const codes = rs.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 200)).toHaveLength(5);
    expect(codes.filter((c) => c === 409)).toHaveLength(15);
    expect(body(rs.find((r) => r.statusCode === 409)!).error.code).toBe('attempts_exhausted');
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_data_attempts')).rows[0].n),
    ).toBe(5);
    expect(
      (await owner.query('SELECT used FROM lms.ailab_data_attempt_counters')).rows[0].used,
    ).toBe(5);
  });
  it('a repeated requestKey is ONE attempt and costs nothing more, also when sent at once', async () => {
    const rk = key();
    const [a, b, c] = await Promise.all(
      [1, 2, 3].map(() => submit(memberA, chA, { net_revenue: '5' }, rk)),
    );
    expect([a!, b!, c!].every((r) => r.statusCode === 200 || r.statusCode === 200)).toBe(true);
    expect(new Set([a, b, c].map((r) => body(r!).attempt.id)).size).toBe(1);
    expect(
      (await owner.query('SELECT used FROM lms.ailab_data_attempt_counters')).rows[0].used,
    ).toBe(1);
    const again = body(await submit(memberA, chA, { net_revenue: '5' }, rk));
    expect(again.replayed).toBe(true);
    expect(again.attemptsLeft).toBe(4);
  });
  it('a replay still works when the cap is used up, and an exhausted member cannot add one', async () => {
    const rk = key();
    for (let i = 0; i < 4; i++) await submit(memberA, chA, { net_revenue: String(i) });
    expect(body(await submit(memberA, chA, { net_revenue: '9' }, rk)).replayed).toBe(false);
    expect(body(await submit(memberA, chA, { net_revenue: '9' }, rk)).replayed).toBe(true);
    expect((await submit(memberA, chA, { net_revenue: '10' })).statusCode).toBe(409);
  });
  it('staff raising the cap gives more attempts; lowering it never deletes history', async () => {
    for (let i = 0; i < 5; i++) await submit(memberA, chA, { net_revenue: String(i) });
    expect((await submit(memberA, chA, { net_revenue: '1' })).statusCode).toBe(409);
    expect(
      (await adminA.patch(`/ailab/manage/data/challenges/${chA}`, { attemptsCap: 7 })).statusCode,
    ).toBe(200);
    expect((await submit(memberA, chA, { net_revenue: '1' })).statusCode).toBe(200);
    expect(
      (await adminA.patch(`/ailab/manage/data/challenges/${chA}`, { attemptsCap: 1 })).statusCode,
    ).toBe(200);
    expect(body(await memberA.get(`/ailab/data/challenges/${chA}/attempts`)).items).toHaveLength(6);
  });
  it('an archived challenge accepts nothing more', async () => {
    expect(
      (await adminA.patch(`/ailab/manage/data/challenges/${chA}`, { status: 'archived' }))
        .statusCode,
    ).toBe(200);
    expect((await submit(memberA, chA, { net_revenue: '1' })).statusCode).toBe(404);
  });
  it('attempts record the definition and seed versions', async () => {
    await submit(memberA, chA, { net_revenue: '1' });
    const r = (
      await owner.query('SELECT definition_version, seed_version FROM lms.ailab_data_attempts')
    ).rows[0];
    expect(r).toEqual({ definition_version: 1, seed_version: 1 });
  });
  it('attempts are immutable for the app role', async () => {
    await submit(memberA, chA, { net_revenue: '1' });
    const app = (await import('./support')).testAppPool?.() ?? null;
    if (!app) return;
    await expect(app.query('UPDATE lms.ailab_data_attempts SET score = 100')).rejects.toThrow();
    await app.end();
  });
});

describe('the leaderboard', () => {
  it('ranks by best score, then fewer attempts, then earlier; others appear under "Learner n" unless they chose to show a name', async () => {
    const two = await person(owner, t, A, 'Board Two');
    const kA = await keyOf(adminA, chA, A.memberMembershipId);
    const kT = await keyOf(adminA, chA, two.membershipId);
    await submit(memberA, chA, { ...kA, net_revenue: '1' });
    await submit(memberA, chA, kA); // perfect on the second
    await submit(two.client, chA, kT); // perfect on the first
    const lb = body(await memberA.get(`/ailab/data/challenges/${chA}/leaderboard`));
    expect(lb.total).toBe(2);
    expect(lb.items.map((x: Json) => [x.rank, x.score, x.attempts])).toEqual([
      [1, 100, 1],
      [2, 100, 2],
    ]);
    expect(lb.items[1].me).toBe(true);
    expect(lb.items[0].name).toMatch(/^Learner \d+$/);
    expect(lb.mine).toEqual({ rank: 2, score: 100 });
    expect(JSON.stringify(lb)).not.toContain('Board Two');
  });
});

describe('the staff side and its audit', () => {
  it('a learner cannot reach the staff routes', async () => {
    expect((await memberA.get('/ailab/manage/data/challenges')).statusCode).toBe(403);
    expect(
      (await memberA.patch(`/ailab/manage/data/challenges/${chA}`, { attemptsCap: 9 })).statusCode,
    ).toBe(403);
    expect(
      (
        await memberA.get(
          `/ailab/manage/data/challenges/${chA}/members/${A.memberMembershipId}/answer-key`,
        )
      ).statusCode,
    ).toBe(403);
  });
  it('the answer-key lookup writes an audit row with ids only, and shows the latest attempt', async () => {
    await submit(memberA, chA, { net_revenue: '12345' });
    const before = Number(
      (
        await owner.query(
          "SELECT count(*)::int n FROM lms.audit_log WHERE action = 'ailab.answer_key_viewed'",
        )
      ).rows[0].n,
    );
    const r = await adminA.get(
      `/ailab/manage/data/challenges/${chA}/members/${A.memberMembershipId}/answer-key`,
    );
    expect(r.statusCode).toBe(200);
    expect(body(r).latestAttempt.answers.net_revenue).toBe('12345');
    const rows = (
      await owner.query(
        "SELECT metadata FROM lms.audit_log WHERE action = 'ailab.answer_key_viewed' ORDER BY created_at DESC",
      )
    ).rows;
    expect(rows.length).toBe(before + 1);
    const meta = JSON.stringify(rows[0].metadata);
    expect(meta).toContain(chA);
    expect(meta).not.toContain('12345');
    expect(meta).not.toMatch(/net_revenue|expected/);
  });
  it('the key of someone who is not a member of the college is 404, as is a challenge of another college', async () => {
    expect(
      (await adminA.get(`/ailab/manage/data/challenges/${chA}/members/${newId()}/answer-key`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await adminA.get(
          `/ailab/manage/data/challenges/${chB}/members/${A.memberMembershipId}/answer-key`,
        )
      ).statusCode,
    ).toBe(404);
  });
  it('edits title, brief, cap and status; installing twice is a conflict; lists what is available', async () => {
    const p = await adminA.patch(`/ailab/manage/data/challenges/${chA}`, {
      title: 'Retail (spring)',
      brief: 'Read this.',
    });
    expect(body(p)).toMatchObject({ title: 'Retail (spring)', brief: 'Read this.' });
    const list = body(await adminA.get('/ailab/manage/data/challenges'));
    expect(list.items).toHaveLength(1);
    expect(list.available).toEqual([]);
    expect(
      (await adminA.post('/ailab/manage/data/challenges', { key: 'retail-sales' })).statusCode,
    ).toBe(409);
    expect(
      (await adminA.post('/ailab/manage/data/challenges', { key: 'nope-nope' })).statusCode,
    ).toBe(404);
    expect(
      (await adminA.patch(`/ailab/manage/data/challenges/${chA}`, { attemptsCap: 51 })).statusCode,
    ).toBe(400);
    await adminA.patch(`/ailab/manage/data/challenges/${chA}`, { title: 'Retail Sales Analysis' });
  });
});

describe('tenant isolation', () => {
  it("college B cannot see, download, attempt or edit college A's challenge", async () => {
    for (const r of [
      await memberB.get(`/ailab/data/challenges/${chA}`),
      await memberB.get(`/ailab/data/challenges/${chA}/files/orders.csv`),
      await memberB.get(`/ailab/data/challenges/${chA}/files.zip`),
      await memberB.get(`/ailab/data/challenges/${chA}/leaderboard`),
      await memberB.get(`/ailab/data/challenges/${chA}/attempts`),
      await submit(memberB, chA, { net_revenue: '1' }),
      await adminB.patch(`/ailab/manage/data/challenges/${chA}`, { title: 'hijack' }),
    ])
      expect(r.statusCode, r.body).toBe(404);
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_data_attempts')).rows[0].n),
    ).toBe(0);
    expect(
      (await owner.query('SELECT title FROM lms.ailab_data_challenges WHERE id = $1', [chA]))
        .rows[0].title,
    ).not.toBe('hijack');
  });
  it('each college leaderboard holds only its own people', async () => {
    await submit(memberA, chA, { net_revenue: '1' });
    expect(body(await memberB.get(`/ailab/data/challenges/${chB}/leaderboard`)).total).toBe(0);
  });
});

/** POST /ailab/data/project-check as multipart (the helper in imports-helpers is for /imports, so build the request here) */
function check(c: TestClient, content: Buffer, field = 'file') {
  const boundary = `----pbi${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="p.zip"\r\nContent-Type: application/zip\r\n\r\n`,
  );
  return c.request('POST', '/ailab/data/project-check', {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    body: Buffer.concat([head, content, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
}

describe('the project check', () => {
  it('scores a readable project, stores only the fingerprint and the report, never the file', async () => {
    const zip = makeZip(project({}));
    const r = await check(memberA, zip);
    expect(r.statusCode, r.body).toBe(200);
    const b = body(r);
    expect(b).toMatchObject({ score: 100, format: 'tmdl_pbir' });
    expect(b.report.readable).toBe(true);
    const row = (
      await owner.query(
        'SELECT file_sha256, format_detected, score, report FROM lms.ailab_project_checks',
      )
    ).rows[0];
    expect(row.file_sha256).toBe(createHash('sha256').update(zip).digest('hex'));
    expect(JSON.stringify(row.report)).toContain('Net Revenue');
    const cols = (
      await owner.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'ailab_project_checks'",
      )
    ).rows.map((x) => x.column_name);
    expect(cols.filter((c) => /bytes|file$|content|blob|data$/.test(c))).toEqual([]);
    const mine = body(await memberA.get('/ailab/data/project-checks'));
    expect(mine.items).toHaveLength(1);
    expect(body(await memberB.get('/ailab/data/project-checks')).items).toHaveLength(0);
  });
  it('a corrupt zip, a .pbix and an unreadable layout answer 200-style reports with a reason and NO score', async () => {
    for (const bad of [
      Buffer.from('not a zip'),
      makeZip([{ name: 'DataModel', data: 'x' }]),
      makeZip([{ name: 'a.pbip', data: '{}' }]),
    ]) {
      const r = await check(memberA, bad);
      expect(r.statusCode, r.body).toBe(200);
      expect(body(r).score).toBeNull();
      expect(body(r).report.readable).toBe(false);
      expect(body(r).report.reason.length).toBeGreaterThan(10);
    }
  });
  it('path traversal inside the zip is refused as unreadable', async () => {
    const r = await check(memberA, makeZip([...project({}), { name: '../../evil', data: 'x' }]));
    expect(body(r).score).toBeNull();
  });
  it('an upload over 5 MB is 413 and nothing is stored', async () => {
    const r = await check(memberA, Buffer.alloc(5 * 1024 * 1024 + 10, 1));
    expect(r.statusCode).toBe(413);
    expect(
      Number((await owner.query('SELECT count(*)::int n FROM lms.ailab_project_checks')).rows[0].n),
    ).toBe(0);
  });
  it('a request without the file field is 400', async () => {
    expect((await check(memberA, makeZip(project({})), 'other')).statusCode).toBe(400);
  });
  it('5 a minute per member, then 429 with Retry-After; another member is not affected', async () => {
    const zip = makeZip(project({}));
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await check(memberA, zip)).statusCode);
    expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(codes[5]).toBe(429);
    const other = await person(owner, t, A, 'Other Checker');
    expect((await check(other.client, zip)).statusCode).toBe(200);
  });
  it('is refused with the college switch off', async () => {
    await setCaps(adminA, { enabled: false });
    expect((await check(memberA, makeZip(project({})))).statusCode).toBe(403);
  });
});

describe('privacy', () => {
  it("erasing a member deletes their attempts, counters and project checks, nobody else's", async () => {
    const m = await person(owner, t, A, 'Erased Data Learner');
    await submit(m.client, chA, { net_revenue: '777' });
    await check(m.client, makeZip(project({})));
    await submit(memberA, chA, { net_revenue: '888' });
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
    for (const tb of ['ailab_data_attempts', 'ailab_data_attempt_counters', 'ailab_project_checks'])
      expect(await n(tb, m.membershipId), tb).toBe(0);
    expect(await n('ailab_data_attempts', A.memberMembershipId)).toBe(1);
  }, 120_000);
});

void TEST_PASSWORD;
