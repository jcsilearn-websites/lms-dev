// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RequestContext } from '../src/core/context';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { award, complete, event, refreshBoards, runJob, textItem } from './rewards-helpers';
import {
  type AuthFixture,
  createAuthFixture,
  createPlatformAdmin,
  TEST_PASSWORD,
  testOwnerPool,
} from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';
import { readZip } from './zip-read';

// Step 15 D: the erasure of the whole ACCOUNT, for a person who had already left the college (so no college erasure ran before).
// XP, streak, badges, board rows, name choice, placement profile and the cached recommendations all go; after the next refresh the
// person is counted by no rollup of Part C.

const KEYS = `k2:${'b'.repeat(40)},k1:${'a'.repeat(40)}`;
const TABLES = [
  'xp_events',
  'xp_ledger',
  'learner_rewards',
  'learner_badges',
  'leaderboard_prefs',
  'leaderboard_rows',
  'diagnostic_scores',
] as const;
const N = 7;

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let p1: TestClient;
let p2: TestClient;
let st: Structure;
let ledgerDir: string;
let e: Exam;
let p: { programId: string; batchId: string };
let readingId: string;
let gone: { membershipId: string; userId: string; email: string };
let exported: Record<string, string>;

const env = () => ({
  TENANT_CACHE_TTL_MS: '3600000',
  DATA_EXPORT_RATE_PER_HOUR: '100000',
  RATE_LIMIT_MAX: '1000000',
  RATE_LIMIT_LOGIN_FAILURES_PER_IP: '100000',
  RATE_LIMIT_AUTH_PER_IP: '100000',
  ERASURE_LEDGER_DIR: ledgerDir,
  SUPPRESSION_HASH_KEYS: KEYS,
});

const countOf = async (table: string): Promise<number> =>
  (
    await owner.query(`SELECT count(*)::int AS n FROM lms.${table} WHERE membership_id = $1`, [
      gone.membershipId,
    ])
  ).rows[0].n;
const counts = async () =>
  Object.fromEntries(await Promise.all(TABLES.map(async (x) => [x, await countOf(x)] as const)));

async function exportOf(client: TestClient): Promise<Record<string, string>> {
  const id = ok(await client.post('/me/data-exports', { password: TEST_PASSWORD })).export
    .id as string;
  await t.app.modules.handlers['privacy.export']!.run(
    { exportId: id },
    {
      jobId: newId(),
      queue: 'privacy.export',
      tenantId: A.tenantId,
      attempt: 1,
      maxAttempts: 3,
      signal: new AbortController().signal,
    },
  );
  const key = (await owner.query('SELECT storage_key FROM lms.data_exports WHERE id = $1', [id]))
    .rows[0].storage_key as string;
  return Object.fromEntries(
    Object.entries(
      readZip(await readFile(path.join(t.app.modules.config.storage.localDir, key))),
    ).map(([n, b]) => [n, b.toString('utf8')]),
  );
}

beforeAll(async () => {
  owner = testOwnerPool(6);
  ledgerDir = await mkdtemp(join(tmpdir(), 'lms-ledger-rwa-'));
  t = makeApp({ logLevel: 'error', env: env() });
  A = await createAuthFixture(owner, 'rwa-a');
  const root1 = await createPlatformAdmin(owner, 'root1@rwa.test');
  const root2 = await createPlatformAdmin(owner, 'root2@rwa.test');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  p1 = await loginAs(t, 'admin.localhost', root1.email);
  p2 = await loginAs(t, 'admin.localhost', root2.email);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, N);
  const skills = await defaultSkills(admin);
  const test = await quiz(e, [
    { stem: 'Placement one', options: ['right', 'wrong'], correct: 0, points: 1 },
  ]);
  ok(
    await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: test.questions[0]!.id,
      tags: [{ skillId: skills.communication!.id, weight: 1 }],
    }),
  );
  p = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
    skills: [{ skillId: skills.communication!.id, levels: [{ name: 'Beginner', minPercent: 0 }] }],
  });
  ok(await admin.put(`/training-programs/${p.programId}/placement`, { itemId: test.item.id }));
  readingId = (await textItem(e, 'A reading')).id as string;
  for (let i = 0; i < N; i++) {
    await test.take(i, ['right']);
    ok(await complete(e, i, readingId));
  }
  const me = e.learners[0]!;
  ok(await me.client.put('/me/leaderboard-preference', { showName: true }));
  await award(t);
  await t.app.modules.skills.service.refreshTenant(A.tenantId);
  await refreshBoards(t);
  await runJob(t, 'cohorts.refresh');
  const who = (
    await owner.query(
      `SELECT u.id, u.email FROM lms.tenant_memberships m JOIN lms.users u ON u.id = m.user_id WHERE m.id = $1`,
      [me.membershipId],
    )
  ).rows[0];
  gone = { membershipId: me.membershipId, userId: who.id, email: who.email };
  exported = await exportOf(me.client);
}, 240_000);
afterAll(async () => {
  await t.close();
  await owner.end();
  await rm(ledgerDir, { recursive: true, force: true });
});

describe('before: the export holds all of it', () => {
  it('XP, streak, badges, board positions, name choice and placement profile', () => {
    const lines = (name: string) => (exported[name] ?? '').trim().split(/\r?\n/);
    expect(lines('xp.csv').length).toBeGreaterThan(2);
    expect(exported['badges.csv']).toContain('First step');
    expect(lines('streaks.csv')).toHaveLength(2);
    expect(lines('leaderboards.csv').length).toBeGreaterThan(1);
    expect(exported['placement-profile.csv']).toContain('Communication');
    expect(JSON.parse(exported['account.json'] ?? '{}').leaderboardNameShown).toBe(true);
  });
});

describe('the erasure of the account', () => {
  it('of a person who had left removes every personal row, the cached recommendations, and the person from every rollup', async () => {
    const ctx = { tenantId: A.tenantId, userId: gone.userId } as RequestContext;
    // fills the in-memory recommendations cache for this person
    expect(
      (await t.app.modules.recommendations.service.mine(ctx, p.programId)).gaps.length,
    ).toBeGreaterThan(0);

    // they leave: the history stays, nothing is erased yet
    ok(await admin.delete(`/members/${gone.userId}`));
    const kept = await counts();
    for (const table of TABLES.filter((x) => x !== 'xp_events'))
      expect(kept[table], table).toBeGreaterThan(0);
    // a completion still waiting for the award run at the moment of the erasure
    await event(owner, {
      tenantId: A.tenantId,
      membershipId: gone.membershipId,
      offeringId: e.offeringId,
      at: new Date().toISOString(),
    });

    const id = ok(await p1.post('/platform/account-erasures', { email: gone.email })).request
      .id as string;
    ok(await p2.post(`/platform/account-erasures/${id}/approve`, {}));
    await owner.query(
      "UPDATE lms.account_erasure_requests SET grace_until = '2026-01-01T00:00:00Z' WHERE id = $1",
      [id],
    );
    expect((await t.app.modules.privacy.erasureService.scanAccounts()).erased).toBe(1);

    const nothing = Object.fromEntries(TABLES.map((x) => [x, 0]));
    expect(await counts()).toEqual(nothing);
    await expect(
      t.app.modules.recommendations.service.mine(ctx, p.programId),
    ).rejects.toMatchObject({ statusCode: 404 });

    // the next refresh of everything writes nothing back
    await award(t);
    await t.app.modules.skills.service.refreshTenant(A.tenantId);
    await refreshBoards(t);
    await runJob(t, 'cohorts.refresh');
    expect(await counts()).toEqual(nothing);

    const rows = await owner.query(
      `SELECT batch_id, learners, completed, member_ids, active_week, on_streak FROM lms.program_stats WHERE tenant_id = $1`,
      [A.tenantId],
    );
    expect(rows.rowCount).toBe(2); // the batch and the whole program
    for (const r of rows.rows) {
      expect(r.learners).toBe(N - 1);
      expect(r.member_ids).toHaveLength(N - 1);
      expect(r.member_ids).not.toContain(gone.membershipId);
      expect(r.active_week).toBe(N - 1);
      expect(r.on_streak).toBe(N - 1);
    }
    const item = await owner.query(
      'SELECT DISTINCT completed FROM lms.program_item_stats WHERE tenant_id = $1 AND item_id = $2',
      [A.tenantId, readingId],
    );
    expect(item.rows).toEqual([{ completed: N - 1 }]);
    const skill = await owner.query(
      'SELECT DISTINCT with_evidence FROM lms.program_skill_stats WHERE tenant_id = $1 AND with_evidence > 0',
      [A.tenantId],
    );
    expect(skill.rows).toEqual([{ with_evidence: N - 1 }]);
    const board = await owner.query(
      `SELECT board_kind, period, count(*)::int AS n, max(rank)::int AS last FROM lms.leaderboard_rows
        WHERE tenant_id = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
      [A.tenantId],
    );
    expect(board.rows.map((r: Json) => [r.board_kind, r.period, r.n, r.last])).toEqual([
      ['batch', 'all', N - 1, N - 1],
      ['batch', 'week', N - 1, N - 1],
      ['program', 'all', N - 1, N - 1],
      ['program', 'week', N - 1, N - 1],
    ]);
  }, 120_000);
});
