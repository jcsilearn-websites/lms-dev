// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reapplyErasures } from '../src/cli/privacy-reapply-erasures';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp, testEnv } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { award, complete, event, refreshBoards, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, TEST_PASSWORD, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';
import { readZip } from './zip-read';

// Step 15 C: XP, streaks, badges, board rows and the placement profile are personal data: in the person's export, gone with the erasure,
// and gone again when the erasure ledger is re-applied after a restore.

const KEYS = `k2:${'b'.repeat(40)},k1:${'a'.repeat(40)}`;
const TABLES = [
  'xp_ledger',
  'learner_rewards',
  'learner_badges',
  'leaderboard_prefs',
  'leaderboard_rows',
  'diagnostic_scores',
] as const;

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let st: Structure;
let ledgerDir: string;
let e: Exam;
let p: { programId: string; batchId: string };

const env = () => ({
  TENANT_CACHE_TTL_MS: '3600000',
  DATA_EXPORT_RATE_PER_HOUR: '100000',
  RATE_LIMIT_MAX: '1000000',
  ERASURE_LEDGER_DIR: ledgerDir,
  SUPPRESSION_HASH_KEYS: KEYS,
});

beforeAll(async () => {
  owner = testOwnerPool(6);
  ledgerDir = await mkdtemp(join(tmpdir(), 'lms-ledger-rw-'));
  t = makeApp({ logLevel: 'error', env: env() });
  A = await createAuthFixture(owner, 'rp-a');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 2);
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
  const reading = await textItem(e, 'A reading');
  for (const i of [0, 1]) {
    await test.take(i, ['right']);
    ok(await complete(e, i, reading.id));
    ok(await e.learners[i]!.client.put('/me/leaderboard-preference', { showName: true }));
  }
  await award(t);
  await t.app.modules.skills.service.refreshTenant(A.tenantId);
  await refreshBoards(t);
}, 180_000);
afterAll(async () => {
  await t.close();
  await owner.end();
  await rm(ledgerDir, { recursive: true, force: true });
});

const countOf = async (table: string, membershipId: string): Promise<number> =>
  (
    await owner.query(`SELECT count(*)::int AS n FROM lms.${table} WHERE membership_id = $1`, [
      membershipId,
    ])
  ).rows[0].n;
const counts = async (membershipId: string) =>
  Object.fromEntries(
    await Promise.all(TABLES.map(async (x) => [x, await countOf(x, membershipId)] as const)),
  );
const nothing = Object.fromEntries(TABLES.map((x) => [x, 0]));

describe('the export', () => {
  it("holds the person's XP, streak, badges, board positions, name choice and placement profile, and nobody else's", async () => {
    const me = e.learners[0]!;
    const created = ok(await me.client.post('/me/data-exports', { password: TEST_PASSWORD }));
    const id = created.export.id as string;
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
    const files = Object.fromEntries(
      Object.entries(
        readZip(await readFile(path.join(t.app.modules.config.storage.localDir, key))),
      ).map(([n, b]) => [n, b.toString('utf8')]),
    );
    const lines = (name: string) => (files[name] ?? '').trim().split(/\r?\n/);
    expect(lines('xp.csv').length).toBeGreaterThan(2);
    expect(files['badges.csv']).toContain('First step');
    expect(lines('streaks.csv')).toHaveLength(2);
    expect(lines('leaderboards.csv').length).toBeGreaterThan(1);
    expect(files['placement-profile.csv']).toContain('Communication');
    expect(JSON.parse(files['account.json'] ?? '{}').leaderboardNameShown).toBe(true);
    const all = Object.values(files).join('\n');
    expect(all).not.toContain(e.learners[1]!.membershipId);
    expect(all).not.toContain('Learner2');
  }, 120_000);
});

describe('erasure', () => {
  it('removes the person from the ledger, the totals, every board and the profile; the other learner keeps everything; a restore is erased again', async () => {
    const [me, other] = [e.learners[0]!, e.learners[1]!];
    const otherBefore = await counts(other.membershipId);
    const mine = await counts(me.membershipId);
    for (const table of TABLES) expect(mine[table], table).toBeGreaterThan(0);
    // what a backup taken now would hold
    const backup: [string, Json][] = [];
    for (const table of TABLES) {
      const r = await owner.query(
        `SELECT row_to_json(x) AS j FROM lms.${table} x WHERE membership_id = $1`,
        [me.membershipId],
      );
      for (const row of r.rows) backup.push([table, row.j]);
    }
    const membership = (
      await owner.query(
        'SELECT status, search_name, search_email FROM lms.tenant_memberships WHERE id = $1',
        [me.membershipId],
      )
    ).rows[0];

    const requestId = ok(await me.client.post('/me/erasure', { password: TEST_PASSWORD })).request
      .id as string;
    ok(await admin.post(`/privacy/erasure-requests/${requestId}/approve`, {}));
    await owner.query(
      "UPDATE lms.erasure_requests SET grace_until = '2026-01-01T00:00:00Z' WHERE id = $1",
      [requestId],
    );
    expect((await t.app.modules.privacy.erasureService.scan()).erased).toBeGreaterThanOrEqual(1);
    expect(await counts(me.membershipId)).toEqual(nothing);
    expect(await counts(other.membershipId)).toEqual(otherBefore);

    // nothing comes back from a completion that was still waiting, or from the jobs
    await event(owner, {
      tenantId: A.tenantId,
      membershipId: me.membershipId,
      offeringId: e.offeringId,
      at: new Date().toISOString(),
    });
    await award(t);
    await t.app.modules.skills.service.refreshTenant(A.tenantId);
    await refreshBoards(t);
    expect(await counts(me.membershipId)).toEqual(nothing);
    expect(await countOf('xp_events', me.membershipId)).toBe(0);
    const board = ok(await other.client.get(`/leaderboards/batch/${p.batchId}`));
    expect(board.items).toHaveLength(1);

    // the restore of an older backup (the ledger is not part of it), then the ledger is applied again
    await owner.query('DELETE FROM lms.membership_display_overrides WHERE membership_id = $1', [
      me.membershipId,
    ]);
    await owner.query('DELETE FROM lms.erasure_requests WHERE membership_id = $1', [
      me.membershipId,
    ]);
    await owner.query(
      'UPDATE lms.tenant_memberships SET status = $2, search_name = $3, search_email = $4 WHERE id = $1',
      [me.membershipId, membership.status, membership.search_name, membership.search_email],
    );
    for (const [table, row] of backup) {
      // generated columns (migration 0096) are made by the database, not restored
      const columns = (
        await owner.query(
          `SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) AS c FROM information_schema.columns
            WHERE table_schema = 'lms' AND table_name = $1 AND is_generated = 'NEVER'`,
          [table],
        )
      ).rows[0].c as string;
      await owner.query(
        `INSERT INTO lms.${table} (${columns}) SELECT ${columns} FROM json_populate_record(null::lms.${table}, $1::json) ON CONFLICT DO NOTHING`,
        [JSON.stringify(row)],
      );
    }
    expect(await countOf('xp_ledger', me.membershipId)).toBe(mine.xp_ledger);
    const r = await reapplyErasures(testEnv(env()));
    expect(r.reapplied).toBeGreaterThanOrEqual(1);
    expect(await counts(me.membershipId)).toEqual(nothing);
    expect(await counts(other.membershipId)).toMatchObject({ xp_ledger: otherBefore.xp_ledger });
  }, 240_000);
});
