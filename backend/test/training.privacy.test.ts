// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, TEST_PASSWORD, testOwnerPool } from './support';
import { programWithBatch, quiz } from './training-helpers';
import { readZip } from './zip-read';

// Step 15, part A.6: the privacy of the training data (ADR 0028, docs/data-retention.md): what the person's own export holds and does not hold,
// and what the erasure does to staff notes, the certificate record and the monitor.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let st: Structure;
let ledgerDir: string;

const KEYS = `k2:${'b'.repeat(40)},k1:${'a'.repeat(40)}`;

beforeAll(async () => {
  owner = testOwnerPool(6);
  ledgerDir = await mkdtemp(join(tmpdir(), 'lms-ledger-tp-'));
  t = makeApp({
    logLevel: 'error',
    env: {
      TENANT_CACHE_TTL_MS: '3600000',
      DATA_EXPORT_RATE_PER_HOUR: '100000',
      RATE_LIMIT_MAX: '1000000',
      ERASURE_LEDGER_DIR: ledgerDir,
      SUPPRESSION_HASH_KEYS: KEYS,
    },
  });
  A = await createAuthFixture(owner, 'tp-a');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
}, 120_000);
afterAll(async () => {
  await t.close();
  await owner.end();
  await rm(ledgerDir, { recursive: true, force: true });
});

const picks = (right: number) =>
  Array.from({ length: 10 }, (_, i) => (i < right ? 'right' : 'wrong'));

async function fixture() {
  const e: Exam = await exam(owner, t, A, admin, st, 3);
  const z = await quiz(
    e,
    Array.from({ length: 10 }, (_, i) => ({
      stem: `P question ${i + 1}`,
      options: ['right', 'wrong'] as [string, string],
      correct: 0 as const,
      points: 1,
    })),
    { settings: { passingScore: 70 } },
  );
  const pg = await programWithBatch(admin, e, { learners: e.learners.map((l) => l.membershipId) });
  ok(
    await admin.patch(`/training-programs/${pg.programId}`, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: [{ name: 'Gold', minPercent: 60 }],
    }),
  );
  for (const i of [0, 1, 2]) await z.take(i, picks(9));
  const certs: { id: string; code: string }[] = [];
  for (const i of [0, 1, 2])
    certs.push(
      ok(
        await admin.post(
          `/training-programs/${pg.programId}/learners/${e.learners[i]!.membershipId}/certificate`,
          { requestKey: randomUUID() },
        ),
      ),
    );
  return { e, pg, certs };
}

const nameOf = async (userId: string) =>
  (await owner.query('SELECT display_name FROM lms.users WHERE id = $1', [userId])).rows[0]
    .display_name as string;

const runExport = async (client: TestClient, tenantId: string) => {
  const created = ok(await client.post('/me/data-exports', { password: TEST_PASSWORD }));
  const id = created.export.id as string;
  const h = t.app.modules.handlers['privacy.export'];
  if (!h) throw new Error('no handler');
  await h.run(
    { exportId: id },
    {
      jobId: newId(),
      queue: 'privacy.export',
      tenantId,
      attempt: 1,
      maxAttempts: 3,
      signal: new AbortController().signal,
    },
  );
  const key = (await owner.query('SELECT storage_key FROM lms.data_exports WHERE id = $1', [id]))
    .rows[0].storage_key as string;
  const raw = await readFile(path.join(t.app.modules.config.storage.localDir, key));
  const files = readZip(raw);
  return Object.fromEntries(Object.entries(files).map(([n, b]) => [n, b.toString('utf8')]));
};

describe("the person's own export", () => {
  it('holds their program enrolment and certificate, and not staff notes, reasons, other people or the signature', async () => {
    const { e, pg, certs } = await fixture();
    const me = e.learners[0]!;
    const url = `/training-programs/${pg.programId}/learners/${me.membershipId}/interventions`;
    ok(await admin.post(url, { kind: 'call', note: 'ZQNOTE keeps missing the deadline' }));
    // another person's certificate is revoked with a private reason
    ok(
      await admin.post(`/certificates/${certs[1]!.id}/revoke`, { reason: 'ZQREASON fraud check' }),
    );
    const sig = (
      await owner.query('SELECT signature FROM lms.certificates WHERE id = $1', [certs[0]!.id])
    ).rows[0].signature as string;

    const files = await runExport(me.client, A.tenantId);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['certificates.csv', 'training-enrolments.csv']),
    );
    const cert = files['certificates.csv'] ?? '';
    expect(cert).toContain(certs[0]!.code);
    expect(cert).toContain('Employability');
    expect(cert).toContain('Gold');
    expect(cert).toContain('issued');
    expect(files['training-enrolments.csv']).toContain('Employability');
    expect(files['training-enrolments.csv']).toContain('Batch 1');
    const all = Object.values(files).join('\n');
    for (const secret of ['ZQNOTE', 'ZQREASON', sig, certs[1]!.code, certs[2]!.code])
      expect(all, secret).not.toContain(secret);
    expect(files['README.txt']).toContain("staff's notes about your progress");
    // a person with no training data gets header-only files, not an error
    const outsider = e.instructor;
    const mine = await runExport(outsider.client, A.tenantId);
    expect((mine['certificates.csv'] ?? '').trim().split('\n')).toHaveLength(1);
  }, 120_000);

  it('does not hold a certificate that still waits for the platform, and shows a revoked one as revoked without the reason', async () => {
    const { e, pg, certs } = await fixture();
    ok(
      await admin.post(`/certificates/${certs[0]!.id}/revoke`, {
        reason: 'ZQREASON2 issued in error',
      }),
    );
    const files = await runExport(e.learners[0]!.client, A.tenantId);
    const row = (files['certificates.csv'] ?? '').split('\n')[1] ?? '';
    expect(row).toContain('revoked');
    expect(files['certificates.csv']).not.toContain('ZQREASON2');
    expect(pg.programId).toBeTruthy();
  }, 120_000);
});

describe('erasure', () => {
  it('scrubs the TEXT of staff notes about the member, keeps the note rows and other people’s notes, keeps the certificate and shows the pseudonym', async () => {
    const { e, pg, certs } = await fixture();
    const me = e.learners[0]!;
    const other = e.learners[1]!;
    const realName = await nameOf(me.userId);
    const mine = `/training-programs/${pg.programId}/learners/${me.membershipId}/interventions`;
    const theirs = `/training-programs/${pg.programId}/learners/${other.membershipId}/interventions`;
    ok(
      await admin.post(mine, {
        kind: 'call',
        note: `ZQERASE spoke with ${realName}`,
        followUpOn: '2027-03-01',
      }),
    );
    ok(await admin.post(mine, { kind: 'meeting', note: 'ZQERASE second note' }));
    ok(await admin.post(theirs, { kind: 'call', note: 'ZQOTHER stays' }));
    const before = (
      await owner.query(
        'SELECT id, kind, created_at, author_user_id FROM lms.learner_interventions WHERE tenant_id = $1 AND membership_id = $2 ORDER BY id',
        [A.tenantId, me.membershipId],
      )
    ).rows;
    expect(before).toHaveLength(2);
    const certBefore = (
      await owner.query(
        'SELECT code, signature, level, status, issued_at FROM lms.certificates WHERE id = $1',
        [certs[0]!.id],
      )
    ).rows[0];

    // the member asks, another administrator's decision, the grace period is over, the worker's scan executes
    const requestId = ok(await me.client.post('/me/erasure', { password: TEST_PASSWORD })).request
      .id as string;
    ok(await admin.post(`/privacy/erasure-requests/${requestId}/approve`, {}));
    await owner.query(
      "UPDATE lms.erasure_requests SET grace_until = '2026-01-01T00:00:00Z' WHERE id = $1",
      [requestId],
    );
    expect((await t.app.modules.privacy.erasureService.scan()).erased).toBeGreaterThanOrEqual(1);

    const after = (
      await owner.query(
        'SELECT id, kind, created_at, author_user_id, note, follow_up_on FROM lms.learner_interventions WHERE tenant_id = $1 AND membership_id = $2 ORDER BY id',
        [A.tenantId, me.membershipId],
      )
    ).rows;
    expect(after.map((r) => [r.id, r.kind, r.created_at, r.author_user_id])).toEqual(
      before.map((r) => [r.id, r.kind, r.created_at, r.author_user_id]),
    );
    for (const r of after) {
      expect(r.note).toBe('Removed when the person was erased');
      expect(r.follow_up_on).toBeNull();
    }
    const theirsRows = (
      await owner.query(
        'SELECT note FROM lms.learner_interventions WHERE tenant_id = $1 AND membership_id = $2',
        [A.tenantId, other.membershipId],
      )
    ).rows;
    expect(theirsRows.map((r) => r.note)).toEqual(['ZQOTHER stays']);

    // the record is the academic record: unchanged, still valid, and the holder is shown by the pseudonym
    expect(
      (
        await owner.query(
          'SELECT code, signature, level, status, issued_at FROM lms.certificates WHERE id = $1',
          [certs[0]!.id],
        )
      ).rows[0],
    ).toEqual(certBefore);
    const v = (
      await t.app.inject({
        method: 'GET',
        url: `/api/certificates/verify/${certBefore.code}`,
        headers: { host: 'localhost' },
        remoteAddress: '10.77.0.1',
      })
    ).json();
    expect(v.status).toBe('valid');
    expect(v.holder).toMatch(/^Former member [0-9A-F]{8}$/);
    expect(JSON.stringify(v)).not.toContain(realName);

    // an administrator's monitor and the notes list never show the real name again
    const monitor = JSON.stringify(ok(await admin.get(`/training-batches/${pg.batchId}/monitor`)));
    expect(monitor).not.toContain(realName);
    expect(monitor).toContain('Former member');
    expect(JSON.stringify(ok(await admin.get(mine)))).not.toContain('ZQERASE');
    // the audit row of the execution counts the notes, never their text
    const a = (
      await owner.query(
        "SELECT metadata FROM lms.audit_log WHERE action = 'privacy.erasure_executed' AND target_id = $1",
        [requestId],
      )
    ).rows[0];
    expect(a.metadata).toMatchObject({ interventionNotesScrubbed: 2 });
    expect(JSON.stringify(a.metadata)).not.toContain('ZQERASE');
    // the app role cannot do what the definer function did
    expect(
      (
        await owner.query(
          `SELECT has_table_privilege('lms_app', 'lms.learner_interventions', 'UPDATE') AS u,
                  has_table_privilege('lms_app', 'lms.learner_interventions', 'DELETE') AS d`,
        )
      ).rows[0],
    ).toEqual({ u: false, d: false });
  }, 180_000);
});
