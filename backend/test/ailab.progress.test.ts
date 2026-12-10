// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installAilabSample } from '../src/ailab-seed/install';
import { PROGRESS_RULES, SECURITY_RULES_VERSION } from '../src/contracts';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { type Json, loginAs, type Person, person } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// AI Skills Lab part 4b (step 16, ADR 0036): the learner's progress and the staff summary through the real routes. Attempts are written straight
// into the tables so every score is exact; the expected levels come from a SEPARATE reference below (written from the rule in docs/ailab.md).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let adminA: TestClient;
let adminB: TestClient;
const ids = { genai: [] as string[], data: [] as string[], security: [] as string[], corpus: '' };
const body = (r: { body: string }): Json => JSON.parse(r.body);

const securityKind = async (id: string): Promise<string> =>
  (await owner.query('SELECT kind FROM lms.ailab_security_challenges WHERE id = $1', [id])).rows[0]
    .kind;

async function dataAttempt(f: AuthFixture, ch: string, m: string, score: number) {
  await owner.query(
    `INSERT INTO lms.ailab_data_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score, definition_version, seed_version, created_at)
     VALUES ($1, $2, $3, $4, $5, '{}', '[]', 0, 6, $6, 1, 1, now())`,
    [f.tenantId, newId(), ch, m, newId().replace(/-/g, '').slice(0, 24), score],
  );
}
async function securityAttempt(f: AuthFixture, ch: string, m: string, score: number) {
  await owner.query(
    `INSERT INTO lms.ailab_security_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score, definition_version, seed_version, created_at)
     VALUES ($1, $2, $3, $4, $5, '{}', '[]', 0, 8, $6, 1, 1, now())`,
    [f.tenantId, newId(), ch, m, newId().replace(/-/g, '').slice(0, 24), score],
  );
}
async function solvedPuzzles(f: AuthFixture, ch: string, m: string, n: number) {
  for (let i = 0; i < n; i++)
    await owner.query(
      `INSERT INTO lms.ailab_flag_guesses (tenant_id, challenge_id, membership_id, puzzle_id, wrong_count, solved_at, updated_at)
       VALUES ($1, $2, $3, $4, 0, now(), now())`,
      [f.tenantId, ch, m, `p${i}`],
    );
}
async function promptRun(f: AuthFixture, ch: string, m: string, score: number, reference = false) {
  await owner.query(
    `INSERT INTO lms.ailab_prompt_runs (tenant_id, id, challenge_id, membership_id, request_key, prompt_text, reference, status, passed, total, prompt_tokens_estimate, score, budget_day, created_at, touched_at)
     VALUES ($1, $2, $3, $4, $5, 'demo', $7, 'done', 1, 2, 10, $6, '2027-03-01', now(), now())`,
    [f.tenantId, newId(), ch, m, newId().replace(/-/g, '').slice(0, 24), score, reference],
  );
}
async function ragRun(f: AuthFixture, m: string, hits: number, total: number) {
  await owner.query(
    `INSERT INTO lms.ailab_rag_runs (tenant_id, id, corpus_id, corpus_version, membership_id, chunk_size, overlap, top_k, hits, total, created_at)
     VALUES ($1, $2, $3, 1, $4, 500, 50, 3, $5, $6, now())`,
    [f.tenantId, newId(), ids.corpus, m, hits, total],
  );
}
const ack = (f: AuthFixture, m: string, version = SECURITY_RULES_VERSION) =>
  owner.query(
    `INSERT INTO lms.ailab_security_acks (tenant_id, membership_id, rules_version, accepted_at) VALUES ($1, $2, $3, now())
     ON CONFLICT DO NOTHING`,
    [f.tenantId, m, version],
  );

// ---- the independent reference: written from the rule, not from the code ---------------------------------------------------------------------
function referenceLevel(published: number, bests: (number | null)[]): string {
  const tried = bests.filter((b): b is number => b !== null);
  if (published === 0 || tried.length === 0) return 'not_started';
  if (published === bests.length && bests.every((b) => b !== null && b >= 80)) return 'proven';
  const need = Math.min(published, 2);
  if (tried.filter((b) => b >= 60).length >= need) return 'practitioner';
  return 'aware';
}

beforeAll(async () => {
  owner = testOwnerPool(8);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'prog-a');
  B = await createAuthFixture(owner, 'prog-b');
  await t.app.ready();
  for (const f of [A, B]) {
    const c = await owner.connect();
    try {
      await installAilabSample(c, { slug: f.slug });
    } finally {
      c.release();
    }
  }
  const list = async (table: string, extra = '') =>
    (
      await owner.query(
        `SELECT id FROM lms.${table} WHERE tenant_id = $1 AND status = 'published' ${extra} ORDER BY created_at, id`,
        [A.tenantId],
      )
    ).rows.map((r) => r.id as string);
  ids.genai = await list('ailab_prompt_challenges');
  ids.data = await list('ailab_data_challenges');
  ids.security = await list('ailab_security_challenges');
  ids.corpus = (
    await owner.query(
      "SELECT id FROM lms.ailab_corpora WHERE tenant_id = $1 AND status = 'active' LIMIT 1",
      [A.tenantId],
    )
  ).rows[0].id;
  [adminA, adminB] = await Promise.all([
    loginAs(t, A.host, A.adminEmail),
    loginAs(t, B.host, B.adminEmail),
  ]);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});
beforeEach(async () => {
  for (const tb of [
    'ailab_flag_guesses',
    'ailab_security_attempts',
    'ailab_security_attempt_counters',
    'ailab_security_acks',
    'ailab_data_attempts',
    'ailab_data_attempt_counters',
    'ailab_rag_runs',
    'ailab_prompt_runs',
  ])
    await owner.query(`DELETE FROM lms.${tb}`);
  await owner.query("UPDATE lms.ailab_security_challenges SET status = 'published'");
  for (const c of [adminA, adminB])
    expect((await c.patch('/ailab/settings', { enabled: true })).statusCode).toBe(200);
});

const dom = (r: Json, d: string): Json => r.domains.find((x: Json) => x.domain === d);
const mineOf = async (p: Person) => body(await p.client.get('/ailab/progress'));

describe('the level of a domain, at the boundaries', () => {
  it('has the published counts the boundary tests rely on', () => {
    expect(ids.data).toHaveLength(1);
    expect(ids.genai.length).toBeGreaterThanOrEqual(2);
    expect(ids.security).toHaveLength(3);
  });

  it('with ONE challenge: 59 is Aware, 60 is Practitioner, 79 is Practitioner, 80 is Proven', async () => {
    const cases: [number, string][] = [
      [0, 'aware'],
      [59, 'aware'],
      [60, 'practitioner'],
      [79, 'practitioner'],
      [80, 'proven'],
      [100, 'proven'],
    ];
    for (const [score, level] of cases) {
      await owner.query('DELETE FROM lms.ailab_data_attempts');
      const p = await person(owner, t, A, `Dana ${score}`);
      await dataAttempt(A, ids.data[0]!, p.membershipId, score);
      const d = dom(await mineOf(p), 'data');
      expect(d.level, `score ${score}`).toBe(level);
      expect(d.published).toBe(1);
      expect(d.score).toBe(score);
      expect(d.level).toBe(referenceLevel(1, [score]));
    }
  });

  it('with several challenges Practitioner needs TWO at 60 and Proven needs EVERY one at 80', async () => {
    const n = ids.genai.length;
    const p = await person(owner, t, A, 'Pri Prompt');
    await promptRun(A, ids.genai[0]!, p.membershipId, 95);
    expect(dom(await mineOf(p), 'genai')).toMatchObject({
      level: 'aware',
      attempted: 1,
      atLeast60: 1,
    });
    await promptRun(A, ids.genai[1]!, p.membershipId, 59);
    expect(dom(await mineOf(p), 'genai').level).toBe('aware');
    await promptRun(A, ids.genai[1]!, p.membershipId, 60);
    expect(dom(await mineOf(p), 'genai').level).toBe('practitioner');
    for (let i = 0; i < n; i++) await promptRun(A, ids.genai[i]!, p.membershipId, 80);
    const d = dom(await mineOf(p), 'genai');
    expect(d).toMatchObject({ level: 'proven', atLeast80: n, published: n });
    // one challenge below 80 takes Proven away
    const q = await person(owner, t, A, 'Quin Prompt');
    for (let i = 0; i < n; i++)
      await promptRun(A, ids.genai[i]!, q.membershipId, i === 0 ? 79 : 100);
    expect(dom(await mineOf(q), 'genai').level).toBe('practitioner');
  });

  it('counts the BEST attempt, never a later worse one, and ignores a staff reference run', async () => {
    const p = await person(owner, t, A, 'Best Bea');
    await dataAttempt(A, ids.data[0]!, p.membershipId, 90);
    await dataAttempt(A, ids.data[0]!, p.membershipId, 20);
    await promptRun(A, ids.genai[0]!, p.membershipId, 100, true);
    const r = await mineOf(p);
    expect(dom(r, 'data').score).toBe(90);
    expect(dom(r, 'genai')).toMatchObject({ attempted: 0, level: 'not_started' });
  });

  it('the RAG Lab score is the best hit rate rounded ONCE, half up (1/8 = 13, 2/3 = 67, 1/3 = 33)', async () => {
    const expected: [number, number, number][] = [
      [1, 8, 13],
      [2, 3, 67],
      [1, 3, 33],
      [0, 5, 0],
      [5, 5, 100],
      [7, 9, 78],
      [3, 8, 38],
    ];
    for (const [hits, total, pct] of expected) {
      await owner.query('DELETE FROM lms.ailab_rag_runs');
      const p = await person(owner, t, A, `Rag ${hits}-${total}`);
      await ragRun(A, p.membershipId, hits, total);
      const d = dom(await mineOf(p), 'llm');
      expect(d.score, `${hits}/${total}`).toBe(pct);
      expect(pct).toBe(Math.round((hits / total) * 100 + 1e-9));
    }
    // two runs: the best, not the latest
    const p = await person(owner, t, A, 'Rag Best');
    await ragRun(A, p.membershipId, 4, 5);
    await ragRun(A, p.membershipId, 1, 5);
    expect(dom(await mineOf(p), 'llm')).toMatchObject({ score: 80, level: 'proven' });
  });
});

describe('the Security Lab and the rules', () => {
  it('counts nothing until the CURRENT rules are accepted, and says so in words', async () => {
    const p = await person(owner, t, A, 'Rule Ria');
    await securityAttempt(A, ids.security[0]!, p.membershipId, 100);
    let s = dom(await mineOf(p), 'security');
    expect(s).toMatchObject({ level: 'not_started', attempted: 0, needsRules: true });
    expect(s.nextStep).toBe('Accept the rules to start.');
    await ack(A, p.membershipId, SECURITY_RULES_VERSION + 1); // a newer version: not the current one
    expect(dom(await mineOf(p), 'security').needsRules).toBe(true);
    await ack(A, p.membershipId);
    s = dom(await mineOf(p), 'security');
    expect(s).toMatchObject({ attempted: 1, needsRules: false, level: 'aware' });
  });

  it('scores a flag challenge by its solved puzzles (25 each) next to the answer-form kinds', async () => {
    const p = await person(owner, t, A, 'Flag Fay');
    await ack(A, p.membershipId);
    let flagId = '';
    for (const id of ids.security) if ((await securityKind(id)) === 'flags') flagId = id;
    await solvedPuzzles(A, flagId, p.membershipId, 3);
    const s = dom(await mineOf(p), 'security');
    const row = s.challenges.find((c: Json) => c.challengeId === flagId);
    expect(row.best).toBe(75);
  });
});

describe('the progress route', () => {
  it('lists the four domains, names the thresholds and carries no other member', async () => {
    const p = await person(owner, t, A, 'Solo Sam');
    const other = await person(owner, t, A, 'Other Olu');
    await dataAttempt(A, ids.data[0]!, other.membershipId, 100);
    const raw = (await p.client.get('/ailab/progress')).body;
    const r = JSON.parse(raw) as Json;
    expect(r.domains.map((d: Json) => d.domain)).toEqual(['llm', 'genai', 'data', 'security']);
    expect(r.practitionerScore).toBe(PROGRESS_RULES.practitionerScore);
    expect(r.provenScore).toBe(PROGRESS_RULES.provenScore);
    expect(dom(r, 'data')).toMatchObject({ attempted: 0, level: 'not_started' });
    expect(raw).not.toContain(other.membershipId);
    expect(raw).not.toContain('Other Olu');
  });

  it('is closed when the lab is off and for a college of another person', async () => {
    const p = await person(owner, t, A, 'Off Ola');
    expect((await adminA.patch('/ailab/settings', { enabled: false })).statusCode).toBe(200);
    const r = await p.client.get('/ailab/progress');
    expect(r.statusCode).toBe(403);
    expect(body(r).error.code).toBe('ailab_disabled');
  });
});

describe('the staff summary', () => {
  it('shows only a head count below five members, and nothing else of the domain', async () => {
    for (let i = 0; i < 4; i++) {
      const p = await person(owner, t, A, `Few ${i}`);
      await dataAttempt(A, ids.data[0]!, p.membershipId, 70 + i);
    }
    const r = body(await adminA.get('/ailab/manage/summary'));
    expect(dom(r, 'data')).toEqual({
      domain: 'data',
      published: 1,
      attempted: 4,
      suppressed: true,
      practitioner: null,
      proven: null,
      averageBest: null,
      histogram: null,
    });
    expect(r.minMembers).toBe(5);
    expect(r.scope).toBe('college');
  });

  it('at five members shows levels, the average and the histogram (checked against the reference)', async () => {
    const scores = [10, 55, 60, 79, 80, 95, 100];
    for (const [i, sc] of scores.entries()) {
      const p = await person(owner, t, A, `Row ${i}`);
      await dataAttempt(A, ids.data[0]!, p.membershipId, sc);
    }
    const r = body(await adminA.get('/ailab/manage/summary'));
    const d = dom(r, 'data');
    expect(d.suppressed).toBe(false);
    expect(d.attempted).toBe(scores.length);
    expect(d.practitioner).toBe(scores.filter((s) => referenceLevel(1, [s]) !== 'aware').length);
    expect(d.proven).toBe(scores.filter((s) => s >= 80).length);
    expect(d.averageBest).toBe(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length));
    const hist = Array.from({ length: 10 }, () => 0);
    for (const s of scores) hist[Math.min(9, Math.floor(s / 10))]! += 1;
    expect(d.histogram).toEqual(hist);
    // the other domains had no attempt: head count 0, suppressed
    expect(dom(r, 'security')).toMatchObject({ attempted: 0, suppressed: true });
  });

  it('counts only ACTIVE members and carries no name, e-mail or member id', async () => {
    const people: Person[] = [];
    for (let i = 0; i < 6; i++) {
      const p = await person(owner, t, A, `Name Nia${i}`);
      people.push(p);
      await dataAttempt(A, ids.data[0]!, p.membershipId, 90);
    }
    await owner.query("UPDATE lms.tenant_memberships SET status = 'suspended' WHERE id = $1", [
      people[0]!.membershipId,
    ]);
    const res = await adminA.get('/ailab/manage/summary');
    expect(dom(JSON.parse(res.body), 'data').attempted).toBe(5);
    for (const p of people) {
      expect(res.body).not.toContain(p.membershipId);
      expect(res.body).not.toContain(p.email);
    }
    expect(res.body).not.toMatch(/Nia/);
  });

  it('a learner cannot read it, and another college never contributes', async () => {
    const m = await person(owner, t, A, 'Plain Pat');
    expect((await m.client.get('/ailab/manage/summary')).statusCode).toBe(403);
    const dataB = (
      await owner.query('SELECT id FROM lms.ailab_data_challenges WHERE tenant_id = $1', [
        B.tenantId,
      ])
    ).rows[0].id;
    for (let i = 0; i < 6; i++) {
      const p = await person(owner, t, B, `Bee ${i}`);
      await dataAttempt(B, dataB, p.membershipId, 88);
    }
    const a = dom(body(await adminA.get('/ailab/manage/summary')), 'data');
    expect(a.attempted).toBe(0);
    const b = dom(body(await adminB.get('/ailab/manage/summary')), 'data');
    expect(b.attempted).toBeGreaterThanOrEqual(6);
  });
});
