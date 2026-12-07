// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import {
  addAssessment,
  addQuestion,
  type Exam,
  exam,
  fixed,
  readAttempt,
  save,
  startAttempt,
  submit,
} from './assessments-helpers';
import type { TestClient } from './client';
import {
  doc,
  errorCode,
  type Json,
  loginAs,
  ok,
  type Person,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { type AuthFixture, createAuthFixture, TEST_PASSWORD, testOwnerPool } from './support';
import { wav } from './wav';
import { readZip } from './zip-read';

// Step 15 B: the recorded answers of speaking questions (ADR 0029): upload, checks, attach, who may hear, audit, tenants, sweeper.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;
let item: Json;
let outsider: Person;
let ledgerDir: string;

beforeAll(async () => {
  owner = testOwnerPool();
  ledgerDir = await mkdtemp(path.join(tmpdir(), 'lms-ledger-rec-'));
  t = makeApp({
    logLevel: 'info',
    env: {
      TENANT_CACHE_TTL_MS: '3600000',
      RATE_LIMIT_MAX: '1000000',
      DATA_EXPORT_RATE_PER_HOUR: '100000',
      ERASURE_LEDGER_DIR: ledgerDir,
      SUPPRESSION_HASH_KEYS: `k1:${'a'.repeat(40)}`,
    },
  });
  A = await createAuthFixture(owner, 'rec-a');
  B = await createAuthFixture(owner, 'rec-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 3);
  outsider = await person(owner, t, A, 'Outsider');
  const speaking = await addQuestion(e.instructor.client, e.courseId, {
    type: 'speaking',
    stem: doc('Introduce yourself'),
    maxSeconds: 10,
  });
  const essay = await addQuestion(e.instructor.client, e.courseId, {
    type: 'essay',
    stem: doc('Write too'),
  });
  item = await addAssessment(e, {
    title: 'Speaking',
    settings: { attemptsAllowed: 5 },
    slots: [fixed(speaking.id, 5), fixed(essay.id, 5)],
  });
});
afterAll(async () => {
  await t.close();
  await owner.end();
  await rm(ledgerDir, { recursive: true, force: true });
});

const base = () => `/offerings/${e.offeringId}`;
const audio = wav(2);
const body = (over: Json = {}) => ({
  position: 1,
  requestKey: randomUUID(),
  contentType: 'audio/wav',
  size: audio.length,
  ...over,
});
const begin = (l: Person, attemptId: string, b: Json) =>
  l.client.post(`${base()}/attempts/${attemptId}/recordings`, b);
const put = async (l: Person, upload: Json, bytes: Buffer) => {
  const r = await l.client.request('PUT', upload.url, {
    body: bytes,
    headers: { ...upload.headers, 'content-length': String(bytes.length) },
  });
  expect(r.statusCode, r.body).toBe(204);
};
const confirm = (l: Person, attemptId: string, recordingId: string) =>
  l.client.post(`${base()}/attempts/${attemptId}/recordings/${recordingId}/confirm`);
const listen = (c: TestClient, recordingId: string) => c.get(`${base()}/recordings/${recordingId}`);

/** begin + upload + confirm */
async function record(l: Person, attemptId: string, bytes = audio): Promise<string> {
  const r = ok(await begin(l, attemptId, body({ size: bytes.length })));
  await put(l, r.upload, bytes);
  ok(await confirm(l, attemptId, r.recordingId));
  return r.recordingId;
}
const rowOf = async (id: string) =>
  (await owner.query('SELECT * FROM lms.speaking_recordings WHERE id = $1', [id])).rows[0];
const fetches = async (id: string) =>
  (
    await owner.query(
      `SELECT actor_user_id AS who, metadata ->> 'as' AS as FROM lms.audit_log
        WHERE action = 'recording.fetch' AND target_id = $1 ORDER BY created_at, id`,
      [id],
    )
  ).rows as { who: string; as: string }[];
const answerOf = async (l: Person, attemptId: string) =>
  (await readAttempt(e, l, attemptId)).questions.find((q: Json) => q.position === 1).answer;

describe('recording an answer', () => {
  let learner: Person;
  let attemptId: string;
  let recordingId: string;
  beforeAll(async () => {
    learner = e.learners[0]!;
    attemptId = (await startAttempt(e, learner, item.id)).attemptId;
  });

  it('gives one upload per request key and stores under the college', async () => {
    const b = body();
    const first = ok(await begin(learner, attemptId, b));
    expect(first).toMatchObject({ status: 'pending', maxSeconds: 10 });
    const life = new Date(first.upload.expiresAt).getTime() - Date.now();
    expect(life).toBeLessThanOrEqual(300_000);
    const again = ok(await begin(learner, attemptId, b));
    expect(again.recordingId).toBe(first.recordingId);
    expect(errorCode(await begin(learner, attemptId, { ...b, size: b.size + 1 }))).toBe(
      'request_key_reused',
    );
    recordingId = first.recordingId;
    expect((await rowOf(recordingId)).storage_key).toBe(`${A.tenantId}/${recordingId}`);
    expect(errorCode(await confirm(learner, attemptId, recordingId))).toBe('upload_missing');
    await put(learner, first.upload, audio);
    expect(ok(await confirm(learner, attemptId, recordingId))).toMatchObject({
      status: 'ready',
      durationSeconds: 2,
    });
    // repeated: the same answer; a replay of the begin: ready, no upload URL
    ok(await confirm(learner, attemptId, recordingId));
    expect(ok(await begin(learner, attemptId, b))).toMatchObject({ status: 'ready', upload: null });
  });

  it('never trusts the declared type, size or length', async () => {
    for (const [bytes, over, code] of [
      [Buffer.from('<html>not audio</html>'), {}, 'recording_content_mismatch'],
      [audio, { contentType: 'audio/webm' }, 'recording_content_mismatch'],
      [audio, { size: audio.length - 1 }, 'recording_content_mismatch'],
      [wav(13), {}, 'audio_too_long'],
    ] as const) {
      const r = ok(await begin(learner, attemptId, body({ size: bytes.length, ...over })));
      const declared = (over as { size?: number }).size;
      // an upload longer than declared is refused by the storage itself; store what fits
      await put(learner, r.upload, declared ? bytes.subarray(0, declared - 1) : bytes);
      expect(errorCode(await confirm(learner, attemptId, r.recordingId)), code).toBe(code);
      expect(await rowOf(r.recordingId)).toMatchObject({
        status: 'deleted',
        deleted_reason: 'rejected',
      });
    }
    expect((await begin(learner, attemptId, body({ contentType: 'video/mp4' }))).statusCode).toBe(
      400,
    );
    expect((await begin(learner, attemptId, body({ size: 11 * 1024 * 1024 }))).statusCode).toBe(
      400,
    );
    expect(errorCode(await begin(learner, attemptId, body({ position: 2 })))).toBe(
      'not_a_speaking_question',
    );
  });

  it('is attached only as a ready recording of this attempt and question', async () => {
    const other = e.learners[1]!;
    const otherAttempt = (await startAttempt(e, other, item.id)).attemptId;
    const theirs = await record(other, otherAttempt);
    const pending = ok(await begin(learner, attemptId, body())).recordingId;
    let rev = 0;
    const attach = (r: string, position = 1) =>
      save(e, learner, attemptId, [{ position, answer: { r }, rev: ++rev, at: rev }]);
    for (const [r, position] of [
      [theirs, 1],
      [pending, 1],
      [randomUUID(), 1],
      [recordingId, 2],
    ] as const)
      expect(ok(await attach(r, position)).applied).toBe(0);
    expect(await answerOf(learner, attemptId)).toBeNull();
    expect(ok(await attach(recordingId)).applied).toBe(1);
    expect(await answerOf(learner, attemptId)).toEqual({ r: recordingId });
  });

  it('may be heard by the learner, the staff of the offering and an administrator, each time audited', async () => {
    const link = ok(await listen(learner.client, recordingId));
    expect(new Date(link.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(120_000);
    const bytes = await learner.client.get(link.url.replace(/^\/api/, ''));
    expect(bytes.statusCode).toBe(200);
    expect(bytes.rawPayload.equals(audio)).toBe(true);
    ok(await listen(e.assistant.client, recordingId));
    ok(await listen(e.instructor.client, recordingId));
    ok(await listen(admin, recordingId));
    expect((await fetches(recordingId)).map((f) => f.as)).toEqual([
      'learner',
      'staff',
      'staff',
      'admin',
    ]);
    // another learner of the same offering: no such recording; a member outside it: no such offering
    expect(errorCode(await listen(e.learners[1]!.client, recordingId))).toBe('recording_not_found');
    expect(errorCode(await listen(outsider.client, recordingId))).toBe('offering_not_found');
    expect(await fetches(recordingId)).toHaveLength(4);
  });

  it('does not exist for another college', async () => {
    const asB = await adminB.get(`${base()}/recordings/${recordingId}`);
    expect(asB.statusCode).toBe(404);
    const foreign = await adminB.post(`${base()}/attempts/${attemptId}/recordings`, body());
    expect([403, 404]).toContain(foreign.statusCode);
    expect(await fetches(recordingId)).toHaveLength(4);
    const rows = await t.db.withTenant(B.tenantId, (tx) =>
      tx.execute(sql`SELECT id FROM lms.speaking_recordings`),
    );
    expect(rows.rows).toEqual([]);
  });

  it('leaves the attempt pending review, and takes no recording after the hand-in', async () => {
    const handed = ok(await submit(e, learner, attemptId));
    expect(handed.status).toBe('submitted');
    expect(errorCode(await begin(learner, attemptId, body()))).toBe('attempt_closed');
  });

  it('the sweeper removes what was refused or never attached, keeps the answer, and says so in the audit log', async () => {
    const kept = recordingId;
    const all = (
      await owner.query(
        'SELECT id, status FROM lms.speaking_recordings WHERE tenant_id = $1 AND attempt_id = $2',
        [A.tenantId, attemptId],
      )
    ).rows as { id: string; status: string }[];
    const sweep = () => t.app.modules.recordings.service.sweep();
    // the next day for these rows
    await owner.query(
      `UPDATE lms.speaking_recordings SET created_at = created_at - interval '2 days' WHERE tenant_id = $1 AND attempt_id = $2`,
      [A.tenantId, attemptId],
    );
    expect(await sweep()).toBeGreaterThanOrEqual(all.length - 1);
    for (const r of all) {
      const now = await rowOf(r.id);
      if (r.id === kept) expect(now).toMatchObject({ status: 'ready', removed_at: null });
      else {
        expect(now.status).toBe('deleted');
        expect(now.removed_at).not.toBeNull();
      }
    }
    ok(await listen(admin, kept));
    expect(await sweep()).toBe(0);
  });

  it('removes the object of an erased member (mark, then sweep)', async () => {
    const row = await rowOf(recordingId);
    await owner.query(
      `UPDATE lms.speaking_recordings SET status = 'deleted', deleted_reason = 'erased', deleted_at = now() WHERE id = $1`,
      [recordingId],
    );
    expect(errorCode(await listen(admin, recordingId))).toBe('recording_not_found');
    expect(await t.app.modules.recordings.service.sweep()).toBe(1);
    await expect(
      rm(path.resolve(t.app.modules.config.storage.localDir, row.storage_key)),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('logs', () => {
  it('carry no signed URL and no storage key of a recording', () => {
    const text = JSON.stringify(t.logs);
    expect(text).toContain('/api/storage/upload/[redacted]');
    expect(text).toContain('/api/storage/download/[redacted]');
    expect(text).not.toMatch(/storage\/(upload|download)\/v2\./);
    expect(text).not.toContain(`${A.tenantId}/`);
  });
});

describe('limits', () => {
  it('caps the recordings of one question', async () => {
    const learner = e.learners[2]!;
    const attemptId = (await startAttempt(e, learner, item.id)).attemptId;
    for (let i = 0; i < 5; i++) ok(await begin(learner, attemptId, body()));
    expect(errorCode(await begin(learner, attemptId, body()))).toBe('too_many_recordings');
  });
});

describe('time decisions, at explicit instants', () => {
  // long ago, so that the other recordings of this file are never due and the sweep of this test touches only its own
  const T = new Date('2026-01-10T18:29:00Z');
  const at = (seconds: number) => new Date(T.getTime() + seconds * 1000).toISOString();
  const day = 86_400;

  it('closes at the deadline plus grace, counts one hour back, and sweeps after a day and 15 minutes', async () => {
    const one = await exam(owner, t, A, admin, st, 1);
    const learner = one.learners[0]!;
    const mine = await addAssessment(one, {
      slots: [
        fixed(
          (
            await addQuestion(one.instructor.client, one.courseId, {
              type: 'speaking',
              stem: doc('When?'),
              maxSeconds: 10,
            })
          ).id,
        ),
      ],
    });
    const attemptId = (await startAttempt(one, learner, mine.id)).attemptId;
    await owner.query('UPDATE lms.attempts SET deadline_at = $2 WHERE id = $1', [
      attemptId,
      at(600),
    ]);
    const dbBegin = async (seconds: number) => {
      const id = randomUUID();
      const r = await owner.query(
        `SELECT lms.recording_begin($1, $2, $3, $4, 1, $5, $6, 'audio/wav', 100, 30, $7) AS r`,
        [A.tenantId, learner.userId, one.offeringId, attemptId, randomUUID(), id, at(seconds)],
      );
      return { result: r.rows[0].r.result as string, id };
    };
    expect((await dbBegin(631)).result).toBe('closed');
    const first = await dbBegin(630);
    expect(first.result).toBe('ok');

    // 60 an hour for one learner, whatever the question: refused ones are removed so that the cap of the question stays out of it
    const free = () =>
      owner.query(
        `UPDATE lms.speaking_recordings SET status = 'deleted', deleted_reason = 'rejected', deleted_at = $2 WHERE attempt_id = $1`,
        [attemptId, at(630)],
      );
    await owner.query('UPDATE lms.attempts SET deadline_at = $2 WHERE id = $1', [
      attemptId,
      at(day),
    ]);
    for (let i = 1; i < 60; i++) {
      await free();
      expect((await dbBegin(630)).result).toBe('ok');
    }
    await free();
    expect((await dbBegin(630 + 3599)).result).toBe('rate_limited');
    const last = await dbBegin(630 + 3600);
    expect(last.result).toBe('ok');

    const sweep = async (seconds: number) =>
      (await owner.query('SELECT r_id FROM lms.recording_sweep($1, 500)', [at(seconds)])).rows.map(
        (r) => r.r_id as string,
      );
    // a refused recording is handed out for deletion 15 minutes after it was started, not before
    expect(await sweep(630 + 899)).not.toContain(first.id);
    expect(await sweep(630 + 900)).toContain(first.id);
    // an unfinished one is abandoned after one day
    await sweep(630 + 3600 + day - 1);
    expect((await rowOf(last.id)).status).toBe('pending');
    expect(await sweep(630 + 3600 + day)).toContain(last.id);
    expect(await rowOf(last.id)).toMatchObject({ status: 'deleted', deleted_reason: 'abandoned' });
  });
});

describe('privacy: the export and the erasure', () => {
  const fileOf = (key: string) => path.resolve(t.app.modules.config.storage.localDir, key);

  it('puts the audio in the learner’s own export, erases it with the person, and again after a restore', async () => {
    // an offering of its own: the helpers of this file work on `e`
    e = await exam(owner, t, A, admin, st, 2);
    const learner = e.learners[0]!;
    const speaking = await addQuestion(e.instructor.client, e.courseId, {
      type: 'speaking',
      stem: doc('Say it'),
    });
    const quizItem = await addAssessment(e, { title: 'Say', slots: [fixed(speaking.id, 5)] });
    const attemptId = (await startAttempt(e, learner, quizItem.id)).attemptId;
    const recordingId = await record(learner, attemptId);
    ok(
      await save(e, learner, attemptId, [
        { position: 1, answer: { r: recordingId }, rev: 1, at: 1 },
      ]),
    );
    ok(await submit(e, learner, attemptId));
    const key = (await rowOf(recordingId)).storage_key as string;

    const created = ok(await learner.client.post('/me/data-exports', { password: TEST_PASSWORD }));
    await t.app.modules.handlers['privacy.export']!.run(
      { exportId: created.export.id },
      {
        jobId: newId(),
        queue: 'privacy.export',
        tenantId: A.tenantId,
        attempt: 1,
        maxAttempts: 3,
        signal: new AbortController().signal,
      },
    );
    const archive = (
      await owner.query('SELECT storage_key FROM lms.data_exports WHERE id = $1', [
        created.export.id,
      ])
    ).rows[0].storage_key as string;
    const files = readZip(await readFile(fileOf(archive)));
    expect(files[`recordings/${recordingId}.wav`]?.equals(audio)).toBe(true);
    expect(files['recordings.csv']!.toString()).toContain(`recordings/${recordingId}.wav`);
    expect(Object.values(files).join(' ')).not.toContain(key);

    const requestId = ok(await learner.client.post('/me/erasure', { password: TEST_PASSWORD }))
      .request.id as string;
    ok(await admin.post(`/privacy/erasure-requests/${requestId}/approve`, {}));
    await owner.query(
      "UPDATE lms.erasure_requests SET grace_until = '2026-01-01T00:00:00Z' WHERE id = $1",
      [requestId],
    );
    await t.app.modules.privacy.erasureService.scan();
    expect(await rowOf(recordingId)).toMatchObject({
      status: 'deleted',
      deleted_reason: 'erased',
    });
    expect(errorCode(await listen(admin, recordingId))).toBe('recording_not_found');
    // too young to remove (its upload URL may still be alive), then removed
    const age = () =>
      owner.query(
        "UPDATE lms.speaking_recordings SET created_at = now() - interval '1 hour' WHERE id = $1",
        [recordingId],
      );
    await t.app.modules.recordings.service.sweep();
    await readFile(fileOf(key));
    await age();
    await t.app.modules.recordings.service.sweep();
    await expect(readFile(fileOf(key))).rejects.toThrow(/ENOENT/);

    // a restore of a backup from before the erasure brings the row (and, say, the object) back; the ledger erases it again
    await owner.query(
      `UPDATE lms.speaking_recordings SET status = 'ready', deleted_reason = NULL, deleted_at = NULL, removed_at = NULL WHERE id = $1`,
      [recordingId],
    );
    await owner.query(
      `DELETE FROM lms.membership_display_overrides WHERE tenant_id = $1 AND membership_id = $2`,
      [A.tenantId, learner.membershipId],
    );
    await writeFile(fileOf(key), audio);
    await t.app.modules.privacy.erasureService.reapplyFromLedger();
    expect(await rowOf(recordingId)).toMatchObject({
      status: 'deleted',
      deleted_reason: 'erased',
    });
    await t.app.modules.recordings.service.sweep();
    await expect(readFile(fileOf(key))).rejects.toThrow(/ENOENT/);
  }, 180_000);
});
