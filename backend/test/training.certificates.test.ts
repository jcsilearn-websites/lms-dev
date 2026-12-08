// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCertificateCode, parseCertificateCode } from '../src/core/certificate-code';
import { createKeyRing, seal } from '../src/core/keyring';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import { TestClient } from './client';
import {
  errorCode,
  type Json,
  loginAs,
  ok,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { blocked, hold } from './mfa-helpers';
import {
  type AuthFixture,
  createAuthFixture,
  createPlatformAdmin,
  TEST_PASSWORD,
  testOwnerPool,
} from './support';
import { programWithBatch, quiz } from './training-helpers';

// Step 15, part A.4: certificates (ADR 0028): approval and idempotent issue, the signed immutable record, revocation, the public check, the PDF.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let root: TestClient;
let st: Structure;
let ledgerDir: string;

beforeAll(async () => {
  owner = testOwnerPool();
  ledgerDir = await mkdtemp(join(tmpdir(), 'lms-cert-ledger-'));
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', ERASURE_LEDGER_DIR: ledgerDir },
  });
  A = await createAuthFixture(owner, 'ce-a');
  B = await createAuthFixture(owner, 'ce-b');
  const plat = await createPlatformAdmin(owner, 'root@ce.test');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  root = new TestClient(t, 'admin.localhost');
  expect((await root.login(plat.email, TEST_PASSWORD)).statusCode).toBe(200);
  st = await structure(admin);
});
afterAll(async () => {
  await t.close();
  await owner.end();
  await rm(ledgerDir, { recursive: true, force: true });
});

const THRESHOLDS = [
  { name: 'Bronze', minPercent: 60 },
  { name: 'Silver', minPercent: 75 },
  { name: 'Gold', minPercent: 90 },
];
const picks = (right: number) =>
  Array.from({ length: 10 }, (_, i) => (i < right ? 'right' : 'wrong'));

/** An offering with a final quiz; `scores[i]` of 10 for learner i; the program passes at 70 and has three levels. */
async function fixture(scores: number[], programOver: Json = {}) {
  const e: Exam = await exam(owner, t, A, admin, st, scores.length);
  const z = await quiz(
    e,
    Array.from({ length: 10 }, (_, i) => ({
      stem: `C question ${i + 1}`,
      options: ['right', 'wrong'] as [string, string],
      correct: 0 as const,
      points: 1,
    })),
    { settings: { passingScore: 70 } },
  );
  const pg = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
  });
  ok(
    await admin.patch(`/training-programs/${pg.programId}`, {
      finalItemId: z.item.id,
      completionRules: { finalPassed: true },
      levelThresholds: THRESHOLDS,
      ...programOver,
    }),
  );
  for (const [i, s] of scores.entries()) await z.take(i, picks(s));
  return { e, pg };
}
const certUrl = (programId: string, m: string) =>
  `/training-programs/${programId}/learners/${m}/certificate`;
const issue = (c: TestClient, programId: string, m: string, key = randomUUID()) =>
  c.post(certUrl(programId, m), { requestKey: key });
const rows = async (programId: string, m: string) =>
  (
    await owner.query(
      'SELECT * FROM lms.certificates WHERE tenant_id = $1 AND program_id = $2 AND membership_id = $3 ORDER BY id',
      [A.tenantId, programId, m],
    )
  ).rows;
let nextIp = 1;
const verify = (code: string, ip = `10.9.${Math.floor(nextIp / 250)}.${(nextIp++ % 250) + 1}`) =>
  t.app.inject({
    method: 'GET',
    url: `/api/certificates/verify/${code}`,
    headers: { host: 'localhost' },
    remoteAddress: ip,
  });

describe('the number', () => {
  it('has a check character: a typo or a transposition is not a number; look-alikes are read as the same', () => {
    const code = generateCertificateCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{17}$/);
    expect(parseCertificateCode(code)).toBe(code);
    for (let i = 0; i < 17; i++) {
      const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
      for (const ch of alphabet)
        if (ch !== code[i])
          expect(parseCertificateCode(code.slice(0, i) + ch + code.slice(i + 1))).toBeNull();
    }
    expect(parseCertificateCode(code.toLowerCase().replace(/(.{4})/g, '$1-'))).toBe(code);
    expect(parseCertificateCode(`${code}0`)).toBeNull();
    expect(parseCertificateCode('')).toBeNull();
  });
});

describe('approval and issue', () => {
  it('refuses an ineligible learner with the failing rules; issues an eligible one once per request key and per person', async () => {
    const { pg, e } = await fixture([9, 5]);
    const no = await issue(admin, pg.programId, e.learners[1]!.membershipId);
    expect(no.statusCode).toBe(409);
    expect(errorCode(no)).toBe('not_eligible');
    expect(no.json().error.details.map((d: Json) => d.path)).toContain('final_passed');
    expect(await rows(pg.programId, e.learners[1]!.membershipId)).toHaveLength(0);

    const m = e.learners[0]!.membershipId;
    const key = randomUUID();
    const first = await issue(admin, pg.programId, m, key);
    expect(first.statusCode).toBe(201);
    const cert = first.json();
    expect(cert).toMatchObject({
      status: 'issued',
      level: 'Gold',
      programId: pg.programId,
      membershipId: m,
      pdfState: 'pending',
    });
    expect(cert.code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}-[0-9A-Z]$/);
    expect(cert.verifyUrl).toMatch(/^https?:\/\/[^/]+\/verify\/[0-9A-Z-]+$/);
    // the same key again: the same certificate, 200
    const again = await issue(admin, pg.programId, m, key);
    expect([again.statusCode, again.json().id]).toEqual([200, cert.id]);
    // another key for the same person and program: the live one is returned, nothing new
    const other = await issue(admin, pg.programId, m);
    expect([other.statusCode, other.json().id]).toEqual([200, cert.id]);
    expect(await rows(pg.programId, m)).toHaveLength(1);
    // the key of one learner cannot be used for another
    const reuse = await issue(admin, pg.programId, e.learners[1]!.membershipId, key);
    expect(errorCode(reuse)).toBe('request_key_reused');
    // audited in the same statement, a PDF job queued with it
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'certificate.approved' AND target_id = $2`,
          [A.tenantId, cert.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.jobs WHERE queue = 'certificates.pdf' AND payload ->> 'certificateId' = $1`,
          [cert.id],
        )
      ).rows[0].n,
    ).toBe(1);
    // who may
    expect(
      (await e.instructor.client.post(certUrl(pg.programId, m), { requestKey: randomUUID() }))
        .statusCode,
    ).toBe(403);
    expect(
      (await adminB.post(certUrl(pg.programId, m), { requestKey: randomUUID() })).statusCode,
    ).toBe(404);
  });

  it('two concurrent approvals of one learner issue exactly ONE certificate', async () => {
    const { pg, e } = await fixture([10]);
    const m = e.learners[0]!.membershipId;
    const h = await hold(owner);
    await h.q(
      `SELECT pg_advisory_xact_lock(hashtextextended('certificate:' || $1::text || $2::text || $3::text, 0))`,
      [A.tenantId, pg.programId, m],
    );
    const calls = Array.from({ length: 2 }, () => issue(admin, pg.programId, m));
    await blocked(owner, '%certificate_issue%', 2);
    await h.commit();
    const res = await Promise.all(calls);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 201]);
    expect(new Set(res.map((r) => r.json().id)).size).toBe(1);
    expect(await rows(pg.programId, m)).toHaveLength(1);
  });

  it('refuses a suspended or removed member, a person outside the batch, and (by the database) a second live certificate', async () => {
    const { pg, e } = await fixture([10, 10]);
    const m = e.learners[0]!.membershipId;
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'suspended' WHERE id = $1`, [m]);
    expect(errorCode(await issue(admin, pg.programId, m))).toBe('learner_not_active');
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'removed' WHERE id = $1`, [m]);
    expect(errorCode(await issue(admin, pg.programId, m))).toBe('learner_not_active');
    const stranger = await person(owner, t, A, 'Outside');
    expect(errorCode(await issue(admin, pg.programId, stranger.membershipId))).toBe(
      'learner_not_enrolled',
    );
    expect(await rows(pg.programId, m)).toHaveLength(0);
    const ok1 = await issue(admin, pg.programId, e.learners[1]!.membershipId);
    expect(ok1.statusCode).toBe(201);
    await expect(
      owner.query(
        `INSERT INTO lms.certificates (id, tenant_id, program_id, batch_id, membership_id, evaluation_id, level, code, signature, status, issued_at, issued_by, request_key)
        SELECT lms.uuid_v7(), tenant_id, program_id, batch_id, membership_id, evaluation_id, level, $2, signature, 'issued', issued_at, issued_by, gen_random_uuid() FROM lms.certificates WHERE id = $1`,
        [ok1.json().id, generateCertificateCode()],
      ),
    ).rejects.toThrow(/certificates_one_live_idx/);
  });
});

describe('the record is immutable', () => {
  it('cannot be changed or deleted, not even by the owner; a revoked one stays revoked', async () => {
    const { pg, e } = await fixture([9]);
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    for (const sqlText of [
      `UPDATE lms.certificates SET level = 'Changed' WHERE id = $1`,
      `UPDATE lms.certificates SET code = '00000000000000000' WHERE id = $1`,
      `UPDATE lms.certificates SET signature = 'x' WHERE id = $1`,
      `UPDATE lms.certificates SET issued_at = now() WHERE id = $1`,
      `UPDATE lms.certificates SET status = 'pending_platform' WHERE id = $1`,
      `DELETE FROM lms.certificates WHERE id = $1`,
    ])
      await expect(owner.query(sqlText, [c.id]), sqlText).rejects.toThrow(
        /certificates_immutable|immutable|never deleted|cannot go back/,
      );
    ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'issued in error' }));
    await expect(
      owner.query(`UPDATE lms.certificates SET status = 'issued' WHERE id = $1`, [c.id]),
    ).rejects.toThrow();
    await expect(
      owner.query(`UPDATE lms.certificates SET revoke_reason = 'other' WHERE id = $1`, [c.id]),
    ).rejects.toThrow();
  });
});

describe('public verification', () => {
  it('answers a valid number with the minimum, a revoked one with the status, and never caches', async () => {
    const { pg, e } = await fixture([9]);
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    const code = c.code.replace(/-/g, '');
    const r = await verify(code);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const body = r.json();
    expect(body).toMatchObject({ status: 'valid', level: 'Gold', program: 'Employability' });
    expect(Object.keys(body).sort()).toEqual([
      'college',
      'holder',
      'issuedAt',
      'level',
      'program',
      'status',
    ]);
    // typed with dashes and in lower case works too
    expect((await verify(c.code.toLowerCase())).json().status).toBe('valid');
    // the college can opt in to showing the score
    ok(await admin.patch(`/training-programs/${pg.programId}`, { showScoresInVerification: true }));
    expect((await verify(code)).json().percent).toBe(90);
    ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'plagiarism found' }));
    const rev = (await verify(code)).json();
    expect(rev.status).toBe('revoked');
    expect(rev.revokedAt).toBeTruthy();
    expect(JSON.stringify(rev)).not.toContain('plagiarism');
  });

  it('cannot be used to enumerate: a typo, an unknown number and a pending one answer the same', async () => {
    const { pg, e } = await fixture([9], { requirePlatformApproval: true });
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    expect(c.status).toBe('pending_platform');
    const real = c.code.replace(/-/g, '');
    const typo = real.slice(0, 5) + (real[5] === '0' ? '1' : '0') + real.slice(6);
    const unknown = generateCertificateCode();
    const answers = await Promise.all([
      verify(real),
      verify(typo),
      verify(unknown),
      verify('nonsense'),
      verify('0'.repeat(17)),
    ]);
    for (const a of answers) {
      expect(a.statusCode).toBe(200);
      expect(a.json()).toEqual({ status: 'not_found' });
    }
  });

  it('is rate limited per address', async () => {
    const c = new TestClient(t, 'localhost');
    const codes = Array.from({ length: 40 }, () => generateCertificateCode());
    const codesStatus: number[] = [];
    for (const code of codes)
      codesStatus.push((await c.get(`/certificates/verify/${code}`)).statusCode);
    expect(codesStatus).toContain(429);
    expect(codesStatus[0]).toBe(200);
  });

  it('a forged, tampered or swapped signature is "invalid", never "valid"', async () => {
    const { pg, e } = await fixture([9, 10]);
    const a = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    const b = (await issue(admin, pg.programId, e.learners[1]!.membershipId)).json();
    const codeA = a.code.replace(/-/g, '');
    const sig = async (id: string) =>
      (await owner.query('SELECT signature FROM lms.certificates WHERE id = $1', [id])).rows[0]
        .signature as string;
    const setSig = async (id: string, value: string) => {
      await owner.query('ALTER TABLE lms.certificates DISABLE TRIGGER certificates_guard');
      try {
        await owner.query('UPDATE lms.certificates SET signature = $2 WHERE id = $1', [id, value]);
      } finally {
        await owner.query('ALTER TABLE lms.certificates ENABLE TRIGGER certificates_guard');
      }
    };
    const original = await sig(a.id);
    expect((await verify(codeA)).json().status).toBe('valid');
    const parts = original.split('.');
    // 1. the mac altered
    await setSig(a.id, `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]!.slice(0, -2)}AA`);
    expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
    // 2. the signature of ANOTHER certificate
    await setSig(a.id, await sig(b.id));
    expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
    // 3. signed with another key (right payload, wrong secret)
    const forgedRing = createKeyRing({
      purpose: 'certificate',
      legacyKey: 'f'.repeat(64),
      legacyEnabled: false,
    });
    await setSig(a.id, seal(forgedRing, 'certificate', parts[2]!));
    expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
    // 4. an unknown key id, and a payload of another purpose-less shape
    await setSig(a.id, `v2.zz.${parts[2]}.${parts[3]}`);
    expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
    await setSig(a.id, 'not-a-token');
    expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
    // 5. a changed field of the row (the level) breaks the stored signature's meaning only if the signed fields change: evaluation id
    await setSig(a.id, original);
    expect((await verify(codeA)).json().status).toBe('valid');
    await owner.query('ALTER TABLE lms.certificates DISABLE TRIGGER certificates_guard');
    try {
      await owner.query(
        "UPDATE lms.certificates SET issued_at = issued_at + interval '1 second' WHERE id = $1",
        [a.id],
      );
      expect((await verify(codeA)).json()).toEqual({ status: 'invalid' });
      await owner.query(
        "UPDATE lms.certificates SET issued_at = issued_at - interval '1 second' WHERE id = $1",
        [a.id],
      );
    } finally {
      await owner.query('ALTER TABLE lms.certificates ENABLE TRIGGER certificates_guard');
    }
    expect((await verify(codeA)).json().status).toBe('valid');
  });
});

describe('revocation', () => {
  it('is a status with a private reason, idempotent, audited without the reason; a new certificate can follow', async () => {
    const { pg, e } = await fixture([9]);
    const m = e.learners[0]!.membershipId;
    const c = (await issue(admin, pg.programId, m)).json();
    const r = ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'wrong learner' }));
    expect(r).toMatchObject({ status: 'revoked', revokeReason: 'wrong learner' });
    expect(
      ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'something else' }))
        .revokeReason,
    ).toBe('wrong learner');
    const audits = (
      await owner.query(
        `SELECT metadata::text AS m FROM lms.audit_log WHERE tenant_id = $1 AND target_id = $2`,
        [A.tenantId, c.id],
      )
    ).rows;
    expect(audits.length).toBeGreaterThanOrEqual(2);
    for (const a of audits) expect(a.m).not.toContain('wrong learner');
    expect((await adminB.post(`/certificates/${c.id}/revoke`, { reason: 'x' })).statusCode).toBe(
      404,
    );
    expect(
      (await e.instructor.client.post(`/certificates/${c.id}/revoke`, { reason: 'x' })).statusCode,
    ).toBe(403);
    expect((await admin.post(`/certificates/${c.id}/revoke`, {})).statusCode).toBe(400);
    expect((await admin.post(`/certificates/${c.id}/revoke`, { reason: '   ' })).statusCode).toBe(
      400,
    );
    // the owner sees the status but never the reason
    const mine = ok(await e.learners[0]!.client.get('/me/certificates'));
    expect(mine.items[0]).toMatchObject({ id: c.id, status: 'revoked', revokeReason: null });
    // the record is still there, and a NEW certificate may be approved (a new number)
    const second = await issue(admin, pg.programId, m);
    expect(second.statusCode).toBe(201);
    expect(second.json().code).not.toBe(c.code);
    expect(await rows(pg.programId, m)).toHaveLength(2);
    const list = ok(await admin.get('/certificates', { query: `programId=${pg.programId}` }));
    expect(list.items).toHaveLength(2);
    expect(
      ok(await admin.get('/certificates', { query: `programId=${pg.programId}&status=revoked` }))
        .items,
    ).toHaveLength(1);
    expect(ok(await adminB.get('/certificates')).items).toEqual([]);
  });
});

describe('a restore of an older backup', () => {
  it('cannot make a revoked certificate valid again: the revocation is in the ledger outside the database, without the reason', async () => {
    const { pg, e } = await fixture([9]);
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'ZQLEDGER private words' }));
    const service = t.app.modules.certificates.service;
    expect((await service.writeRevocationLedger()).written).toBeGreaterThanOrEqual(1);
    expect(await service.writeRevocationLedger()).toEqual({ written: 0 });

    const text = await readFile(join(ledgerDir, 'erasure-ledger.jsonl'), 'utf8');
    expect(text).not.toContain('ZQLEDGER');
    const entry = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((x) => x.requestId === c.id);
    expect(Object.keys(entry).sort()).toEqual(['at', 'level', 'requestId', 'tenantId', 'v']);
    expect(entry).toMatchObject({ level: 'certificate', tenantId: A.tenantId });
    // the erasure re-apply does not mistake it for a person
    expect(await t.app.modules.privacy.erasureService.reapplyFromLedger()).toMatchObject({
      entries: 0,
    });

    // "restore" a state from before the revocation (the guard refuses this to everyone, so it is switched off for it)
    await owner.query('ALTER TABLE lms.certificates DISABLE TRIGGER certificates_guard');
    await owner.query(
      `UPDATE lms.certificates SET status = 'issued', revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL,
              revocation_ledger_at = NULL WHERE id = $1`,
      [c.id],
    );
    await owner.query('ALTER TABLE lms.certificates ENABLE TRIGGER certificates_guard');
    expect((await verify(parseCertificateCode(c.code)!)).json().status).toBe('valid');

    const first = await service.reapplyRevocations();
    expect(first.reapplied).toBe(1);
    const after = (await verify(parseCertificateCode(c.code)!)).json();
    expect(after).toMatchObject({ status: 'revoked', revokedAt: entry.at });
    expect(JSON.stringify(after)).not.toContain('restore');
    const audit = await owner.query(
      `SELECT actor_user_id FROM lms.audit_log WHERE target_id = $1 AND action = 'certificate.revoked_after_restore'`,
      [c.id],
    );
    expect(audit.rows).toEqual([{ actor_user_id: null }]);
    expect(await service.reapplyRevocations()).toMatchObject({ reapplied: 0 });
  });
});

describe('the second approval by the platform', () => {
  it('waits as pending, is approved once by a platform administrator (both audit logs), and only then is valid', async () => {
    const { pg, e } = await fixture([10], { requirePlatformApproval: true });
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    expect(c).toMatchObject({ status: 'pending_platform', pdfState: 'none' });
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.jobs WHERE queue = 'certificates.pdf' AND payload ->> 'certificateId' = $1`,
          [c.id],
        )
      ).rows[0].n,
    ).toBe(0);
    const pending = ok(await root.get('/platform/certificates/pending'));
    expect(pending.items.map((x: Json) => x.id)).toContain(c.id);
    expect(pending.items.find((x: Json) => x.id === c.id).tenantSlug).toBe(A.slug);
    // the college side has no door to it
    expect(
      (await admin.post(`/platform/certificates/${c.id}/approve`)).statusCode,
    ).toBeGreaterThanOrEqual(401);
    expect((await admin.get('/platform/certificates/pending')).statusCode).toBeGreaterThanOrEqual(
      401,
    );
    const done = ok(await root.post(`/platform/certificates/${c.id}/approve`));
    expect(done).toEqual({ id: c.id, status: 'issued' });
    expect(ok(await root.post(`/platform/certificates/${c.id}/approve`)).status).toBe('issued');
    expect((await verify(c.code.replace(/-/g, ''))).json().status).toBe('valid');
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.jobs WHERE queue = 'certificates.pdf' AND payload ->> 'certificateId' = $1`,
          [c.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.platform_audit_log WHERE action = 'platform.certificate_approved' AND target_id = $1`,
          [c.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'certificate.platform_approved' AND target_id = $2`,
          [A.tenantId, c.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      ok(await root.get('/platform/certificates/pending')).items.map((x: Json) => x.id),
    ).not.toContain(c.id);
  });
});

describe('the PDF', () => {
  it('is made by the job with the same bytes every time, downloaded by the owner and an administrator only, audited', async () => {
    const { pg, e } = await fixture([9, 10]);
    const c = (await issue(admin, pg.programId, e.learners[0]!.membershipId)).json();
    const svc = t.app.modules.certificates.service;
    expect((await svc.buildPdf(A.tenantId, c.id, { attempt: 1, maxAttempts: 5 })).built).toBe(1);
    const row = (
      await owner.query(
        'SELECT pdf_state, pdf_key, pdf_size, pdf_sha256 FROM lms.certificates WHERE id = $1',
        [c.id],
      )
    ).rows[0];
    expect(row.pdf_state).toBe('ready');
    const sha = row.pdf_sha256;
    // making it again gives the same bytes
    ok(
      (await admin
        .post(`/certificates/${c.id}/pdf`)
        .then((r) => ({ ...r, json: () => r.json() }))) as never,
    ).queued;
    expect((await svc.buildPdf(A.tenantId, c.id, { attempt: 1, maxAttempts: 5 })).built).toBe(1);
    expect(
      (await owner.query('SELECT pdf_sha256 FROM lms.certificates WHERE id = $1', [c.id])).rows[0]
        .pdf_sha256,
    ).toBe(sha);
    // the owner and an administrator get a link; another learner and another college do not
    const link = ok(await e.learners[0]!.client.get(`/me/certificates/${c.id}/download`));
    expect(link.fileName).toMatch(/^certificate-.*\.pdf$/);
    expect(link.url).toBeTruthy();
    ok(await admin.get(`/certificates/${c.id}/download`));
    expect((await e.learners[1]!.client.get(`/me/certificates/${c.id}/download`)).statusCode).toBe(
      404,
    );
    expect((await adminB.get(`/certificates/${c.id}/download`)).statusCode).toBe(404);
    expect((await e.learners[1]!.client.get(`/certificates/${c.id}/download`)).statusCode).toBe(
      403,
    );
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'certificate.downloaded' AND target_id = $2`,
          [A.tenantId, c.id],
        )
      ).rows[0].n,
    ).toBe(2);
    // a revoked certificate cannot be downloaded
    ok(await admin.post(`/certificates/${c.id}/revoke`, { reason: 'test' }));
    expect(errorCode(await e.learners[0]!.client.get(`/me/certificates/${c.id}/download`))).toBe(
      'certificate_revoked',
    );
  });

  it('is deleted when the holder is erased; the record stays and shows the pseudonym', async () => {
    const { pg, e } = await fixture([9]);
    const m = e.learners[0]!.membershipId;
    const c = (await issue(admin, pg.programId, m)).json();
    const svc = t.app.modules.certificates.service;
    await svc.buildPdf(A.tenantId, c.id, { attempt: 1, maxAttempts: 5 });
    expect(
      (await owner.query('SELECT pdf_key FROM lms.certificates WHERE id = $1', [c.id])).rows[0]
        .pdf_key,
    ).toBeTruthy();
    await owner.query(
      `INSERT INTO lms.membership_display_overrides (tenant_id, membership_id, pseudonym) VALUES ($1, $2, 'Former member AB12CD34')`,
      [A.tenantId, m],
    );
    expect(
      (await owner.query('SELECT pdf_purge_after FROM lms.certificates WHERE id = $1', [c.id]))
        .rows[0].pdf_purge_after,
    ).not.toBeNull();
    expect((await svc.purgePdfs()).purged).toBeGreaterThanOrEqual(1);
    const after = (
      await owner.query(
        'SELECT pdf_state, pdf_key, status, code FROM lms.certificates WHERE id = $1',
        [c.id],
      )
    ).rows[0];
    expect(after).toMatchObject({ pdf_state: 'purged', pdf_key: null, status: 'issued' });
    const v = (await verify(after.code)).json();
    expect(v).toMatchObject({ status: 'valid', holder: 'Former member AB12CD34' });
    // nothing is made again for an erased person
    expect((await svc.buildPdf(A.tenantId, c.id, { attempt: 1, maxAttempts: 5 })).built).toBe(0);
    expect(errorCode(await admin.post(`/certificates/${c.id}/pdf`))).toBe('pdf_not_ready');
  });
});
