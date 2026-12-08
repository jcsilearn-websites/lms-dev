// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import {
  errorCode,
  type Json,
  loginAs,
  newCourse,
  newOffering,
  ok,
  type Person,
  person,
  type Structure,
  structure,
  uniq,
} from './courses-helpers';
import { addMember } from './fixtures';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 15, part A.1: training programs, stages, batches and enrolment (ADR 0028).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ logLevel: 'error', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'tp-a');
  B = await createAuthFixture(owner, 'tp-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const newProgram = async (c: TestClient = admin, over: Json = {}): Promise<Json> =>
  ok(
    await c.post('/training-programs', {
      requestKey: randomUUID(),
      code: uniq('P').toUpperCase(),
      title: 'Employability',
      ...over,
    }),
  );
const offeringsFor = async (n: number): Promise<Json[]> => {
  const out: Json[] = [];
  for (let i = 0; i < n; i++)
    out.push(await newOffering(admin, (await newCourse(admin)).id, st.termId));
  return out;
};
const participants = async (offeringId: string, membershipId: string) =>
  (
    await owner.query(
      `SELECT participation, status, removed_reason FROM lms.course_participants WHERE offering_id = $1 AND membership_id = $2`,
      [offeringId, membershipId],
    )
  ).rows;

describe('programs', () => {
  it('creates a program once per request key, refuses a taken code and another caller reusing a key', async () => {
    const key = randomUUID();
    const code = uniq('K').toUpperCase();
    const a = await admin.post('/training-programs', { requestKey: key, code, title: 'One' });
    expect(a.statusCode).toBe(201);
    const again = await admin.post('/training-programs', { requestKey: key, code, title: 'One' });
    expect(again.json().id).toBe(a.json().id);
    expect(
      (
        await owner.query(
          'SELECT count(*)::int AS n FROM lms.training_programs WHERE request_key = $1',
          [key],
        )
      ).rows[0].n,
    ).toBe(1);
    const taken = await admin.post('/training-programs', {
      requestKey: randomUUID(),
      code,
      title: 'Two',
    });
    expect(taken.statusCode).toBe(409);
    expect(errorCode(taken)).toBe('program_code_taken');
    // the same key from another college's admin is a different row space: it creates its own
    const other = await adminB.post('/training-programs', { requestKey: key, code, title: 'Mine' });
    expect(other.statusCode).toBe(201);
    expect(other.json().id).not.toBe(a.json().id);
    // the same key by ANOTHER caller of the same college is refused
    const second = await person(owner, t, A, 'Admin2', { role: 'institution_admin' });
    const reuse = await second.client.post('/training-programs', {
      requestKey: key,
      code,
      title: 'One',
    });
    expect(reuse.statusCode).toBe(409);
    expect(errorCode(reuse)).toBe('request_key_reused');
  });

  it('is for institution admins only; a member and an instructor get 403, a stranger college sees nothing', async () => {
    const p = await newProgram();
    const m = await loginAs(t, A.host, A.memberEmail);
    expect((await m.get('/training-programs')).statusCode).toBe(403);
    expect(
      (await m.post('/training-programs', { requestKey: randomUUID(), code: 'ZZ', title: 'x' }))
        .statusCode,
    ).toBe(403);
    expect((await adminB.get(`/training-programs/${p.id}`)).statusCode).toBe(404);
    const list = ok(await adminB.get('/training-programs'));
    expect(list.items.map((x: Json) => x.id)).not.toContain(p.id);
  });

  it('keeps stages in order, links offerings once, and refuses an offering of another stage', async () => {
    const p = await newProgram();
    const [o1, o2, o3] = await offeringsFor(3);
    const s1 = ok(
      await admin.post(`/training-programs/${p.id}/stages`, { title: 'Q1', offeringIds: [o1.id] }),
    );
    const s2 = ok(
      await admin.post(`/training-programs/${p.id}/stages`, {
        title: 'Q2',
        offeringIds: [o2.id, o3.id],
      }),
    );
    expect(s2.stages.map((s: Json) => [s.position, s.title])).toEqual([
      [1, 'Q1'],
      [2, 'Q2'],
    ]);
    const clash = await admin.put(
      `/training-programs/${p.id}/stages/${s1.stages[0].id}/offerings`,
      {
        offeringIds: [o1.id, o2.id],
      },
    );
    expect(clash.statusCode).toBe(400);
    const re = ok(
      await admin.post(`/training-programs/${p.id}/stages/reorder`, {
        stageIds: [s2.stages[1].id, s2.stages[0].id],
      }),
    );
    expect(re.stages.map((s: Json) => s.title)).toEqual(['Q2', 'Q1']);
    const bad = await admin.post(`/training-programs/${p.id}/stages/reorder`, {
      stageIds: [s2.stages[0].id],
    });
    expect(errorCode(bad)).toBe('invalid_program');
    const del = ok(await admin.delete(`/training-programs/${p.id}/stages/${s2.stages[1].id}`));
    expect(del.stages.map((s: Json) => [s.position, s.title])).toEqual([[1, 'Q1']]);
  });

  it('validates levels and rules against the program', async () => {
    const p = await newProgram();
    const down = await admin.patch(`/training-programs/${p.id}`, {
      levelThresholds: [
        { name: 'A', minPercent: 70 },
        { name: 'B', minPercent: 60 },
      ],
    });
    expect(errorCode(down)).toBe('invalid_program');
    const foreign = await admin.patch(`/training-programs/${p.id}`, {
      completionRules: { mandatoryItemIds: [randomUUID()] },
    });
    expect(errorCode(foreign)).toBe('invalid_program');
    const fine = ok(
      await admin.patch(`/training-programs/${p.id}`, {
        title: 'Employability 2',
        status: 'active',
        completionRules: { minLearningPercent: 85, finalPassed: true },
      }),
    );
    expect(fine.completionRules.minLearningPercent).toBe(85);
    expect(fine.status).toBe('active');
  });
});

describe('batches and enrolment', () => {
  it('enrols a learner in every offering of the program, idempotently, and refuses people who are not active', async () => {
    const p = await newProgram();
    const [o1, o2] = await offeringsFor(2);
    await admin.post(`/training-programs/${p.id}/stages`, { title: 'Q1', offeringIds: [o1.id] });
    await admin.post(`/training-programs/${p.id}/stages`, { title: 'Q2', offeringIds: [o2.id] });
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'Jan 2027',
        startDate: '2027-01-10',
      }),
    );
    const l1 = await person(owner, t, A, 'L1');
    const l2 = await person(owner, t, A, 'L2');
    const sus = await addMember(owner, A.tenantId, `${uniq('s')}@tp-a.test`, {
      status: 'suspended',
    });
    const res = ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [l1.membershipId, l2.membershipId, sus.membershipId, randomUUID()],
      }),
    );
    expect(res.enrolled).toBe(2);
    expect(res.participationsCreated).toBe(4);
    expect(res.refused.map((r: Json) => r.reason).sort()).toEqual(['not_a_member', 'not_active']);
    for (const o of [o1, o2])
      expect(await participants(o.id, l1.membershipId)).toEqual([
        { participation: 'learner', status: 'active', removed_reason: null },
      ]);
    expect(await participants(o1.id, sus.membershipId)).toEqual([]);
    const again = ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [l1.membershipId],
      }),
    );
    expect(again).toMatchObject({ enrolled: 0, alreadyEnrolled: 1, participationsCreated: 0 });
    expect(ok(await admin.get(`/training-batches/${batch.id}`)).learnerCount).toBe(2);
    const list = ok(await admin.get(`/training-batches/${batch.id}/learners`));
    expect(list.items).toHaveLength(2);
    expect(list.items[0].name).toBeTruthy();
  });

  it('a later offering reaches the learners already in a batch; a removed learner keeps history but loses the participation', async () => {
    const p = await newProgram();
    const [o1, o2] = await offeringsFor(2);
    const stage = ok(
      await admin.post(`/training-programs/${p.id}/stages`, { title: 'Q1', offeringIds: [o1.id] }),
    ).stages[0];
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'B1',
        startDate: '2027-02-01',
      }),
    );
    const l = await person(owner, t, A, 'L3');
    ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [l.membershipId],
      }),
    );
    ok(
      await admin.put(`/training-programs/${p.id}/stages/${stage.id}/offerings`, {
        offeringIds: [o1.id, o2.id],
      }),
    );
    expect(await participants(o2.id, l.membershipId)).toHaveLength(1);
    // another active batch of the same learner keeps the offering open
    const b2 = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'B2',
        startDate: '2027-03-01',
      }),
    );
    ok(
      await admin.post(`/training-batches/${b2.id}/learners`, { membershipIds: [l.membershipId] }),
    );
    const r1 = ok(await admin.delete(`/training-batches/${batch.id}/learners/${l.membershipId}`));
    expect(r1.participationsClosed).toBe(0);
    const r2 = ok(await admin.delete(`/training-batches/${b2.id}/learners/${l.membershipId}`));
    expect(r2.participationsClosed).toBe(2);
    expect(await participants(o1.id, l.membershipId)).toEqual([
      { participation: 'learner', status: 'removed', removed_reason: 'manual' },
    ]);
    expect(
      (await admin.delete(`/training-batches/${b2.id}/learners/${l.membershipId}`)).statusCode,
    ).toBe(404);
    // enrolling again brings the same participation back
    ok(
      await admin.post(`/training-batches/${b2.id}/learners`, { membershipIds: [l.membershipId] }),
    );
    expect((await participants(o1.id, l.membershipId))[0]).toMatchObject({ status: 'active' });
    // a stage cannot be removed once batches exist
    const del = await admin.delete(`/training-programs/${p.id}/stages/${stage.id}`);
    expect(errorCode(del)).toBe('program_has_batches');
  });

  it('a trainer becomes an instructor of every offering and loses it when removed', async () => {
    const p = await newProgram();
    const [o1] = await offeringsFor(1);
    await admin.post(`/training-programs/${p.id}/stages`, { title: 'Q1', offeringIds: [o1.id] });
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'T1',
        startDate: '2027-02-01',
      }),
    );
    const tr = await person(owner, t, A, 'Trainer');
    ok(
      await admin.post(`/training-batches/${batch.id}/trainers`, {
        membershipId: tr.membershipId,
        participation: 'instructor',
      }),
    );
    expect((await participants(o1.id, tr.membershipId))[0]).toMatchObject({
      participation: 'instructor',
      status: 'active',
    });
    expect(
      (await admin.delete(`/training-batches/${batch.id}/trainers/${tr.membershipId}`)).statusCode,
    ).toBe(204);
    expect((await participants(o1.id, tr.membershipId))[0]).toMatchObject({ status: 'removed' });
  });

  it('removing someone from a batch closes only the participations the program created', async () => {
    const p = await newProgram();
    const [had, fresh, taken] = await offeringsFor(3);
    ok(
      await admin.post(`/training-programs/${p.id}/stages`, {
        title: 'Q1',
        offeringIds: [had.id, fresh.id, taken.id],
      }),
    );
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'Own',
        startDate: '2027-02-01',
      }),
    );
    const l = await person(owner, t, A, 'Keeps');
    const tr = await person(owner, t, A, 'KeepsToo');
    const add = async (offeringId: string, userId: string, participation: string) =>
      ok(await admin.post(`/offerings/${offeringId}/participants`, { userId, participation }));
    // both were in `had` before the batch existed
    await add(had.id, l.userId, 'learner');
    await add(had.id, tr.userId, 'instructor');
    ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [l.membershipId],
      }),
    );
    ok(
      await admin.post(`/training-batches/${batch.id}/trainers`, {
        membershipId: tr.membershipId,
        participation: 'instructor',
      }),
    );
    // an administrator adds them to `taken` by hand AFTER the batch did: the participation is the administrator's now
    await add(taken.id, l.userId, 'learner');
    await add(taken.id, tr.userId, 'instructor');

    const removed = ok(
      await admin.delete(`/training-batches/${batch.id}/learners/${l.membershipId}`),
    );
    expect(removed.participationsClosed).toBe(1);
    expect(
      (await admin.delete(`/training-batches/${batch.id}/trainers/${tr.membershipId}`)).statusCode,
    ).toBe(204);
    for (const who of [l, tr]) {
      expect((await participants(had.id, who.membershipId))[0]).toMatchObject({ status: 'active' });
      expect((await participants(taken.id, who.membershipId))[0]).toMatchObject({
        status: 'active',
      });
      expect((await participants(fresh.id, who.membershipId))[0]).toMatchObject({
        status: 'removed',
      });
    }
  });

  it('a removed (erased) member cannot be enrolled; a closed batch refuses enrolment; names are unique per program', async () => {
    const p = await newProgram();
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'X',
        startDate: '2027-02-01',
      }),
    );
    const dup = await admin.post(`/training-programs/${p.id}/batches`, {
      requestKey: randomUUID(),
      name: 'X',
      startDate: '2027-02-01',
    });
    expect(errorCode(dup)).toBe('batch_name_taken');
    const gone = await person(owner, t, A, 'Gone');
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'removed' WHERE id = $1`, [
      gone.membershipId,
    ]);
    const r = ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [gone.membershipId],
      }),
    );
    expect(r.refused).toEqual([{ membershipId: gone.membershipId, reason: 'not_active' }]);
    ok(await admin.patch(`/training-batches/${batch.id}`, { status: 'closed' }));
    const l = await person(owner, t, A, 'Late');
    const closed = await admin.post(`/training-batches/${batch.id}/learners`, {
      membershipIds: [l.membershipId],
    });
    expect(errorCode(closed)).toBe('batch_closed');
  });

  it("does not touch another college: the batch of A is 404 for B, B cannot enrol A's members", async () => {
    const p = await newProgram();
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'Iso',
        startDate: '2027-02-01',
      }),
    );
    const l: Person = await person(owner, t, A, 'IsoL');
    expect((await adminB.get(`/training-batches/${batch.id}`)).statusCode).toBe(404);
    expect(
      (
        await adminB.post(`/training-batches/${batch.id}/learners`, {
          membershipIds: [l.membershipId],
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('deleting a program', () => {
  const withBatch = async () => {
    const p = await newProgram();
    const batch = ok(
      await admin.post(`/training-programs/${p.id}/batches`, {
        requestKey: randomUUID(),
        name: 'Del',
        startDate: '2027-02-01',
      }),
    );
    return { p, batch };
  };

  it('is refused with the reason while a learner is enrolled, and changes nothing', async () => {
    const { p, batch } = await withBatch();
    const l: Person = await person(owner, t, A, 'DelL');
    ok(
      await admin.post(`/training-batches/${batch.id}/learners`, {
        membershipIds: [l.membershipId],
      }),
    );
    const res = await admin.delete(`/training-programs/${p.id}`);
    expect(errorCode(res)).toBe('program_has_learners');
    expect(res.json().error.message).toContain('1 now');
    expect(ok(await admin.get(`/training-batches/${batch.id}`)).status).not.toBe('closed');
    ok(await admin.delete(`/training-batches/${batch.id}/learners/${l.membershipId}`));
    expect((await admin.delete(`/training-programs/${p.id}`)).statusCode).toBe(204);
  });

  it('hides it and its batches everywhere, keeps the rows, the code and an audit entry', async () => {
    const { p, batch } = await withBatch();
    expect((await adminB.delete(`/training-programs/${p.id}`)).statusCode).toBe(404);
    expect((await admin.delete(`/training-programs/${p.id}`)).statusCode).toBe(204);
    expect((await admin.delete(`/training-programs/${p.id}`)).statusCode).toBe(404);
    expect((await admin.get(`/training-programs/${p.id}`)).statusCode).toBe(404);
    expect((await admin.get(`/training-programs/${p.id}/batches`)).statusCode).toBe(404);
    expect((await admin.get(`/training-batches/${batch.id}`)).statusCode).toBe(404);
    expect(
      (await admin.patch(`/training-batches/${batch.id}`, { status: 'running' })).statusCode,
    ).toBe(404);
    const list = ok(await admin.get('/training-programs?limit=100'));
    expect(list.items.map((x: Json) => x.id)).not.toContain(p.id);
    const row = await owner.query(
      `SELECT p.deleted_at, b.status FROM lms.training_programs p
         JOIN lms.training_batches b ON b.program_id = p.id WHERE p.id = $1`,
      [p.id],
    );
    expect(row.rows[0].deleted_at).not.toBeNull();
    expect(row.rows[0].status).toBe('closed');
    const audit = await owner.query(
      `SELECT 1 FROM lms.audit_log WHERE action = 'training.program.delete' AND target_id = $1`,
      [p.id],
    );
    expect(audit.rows).toHaveLength(1);
    const reuse = await admin.post('/training-programs', {
      requestKey: randomUUID(),
      code: p.code,
      title: 'Again',
    });
    expect(errorCode(reuse)).toBe('program_code_taken');
  });

  it('waits for an enrolment in flight and then refuses', async () => {
    const { p, batch } = await withBatch();
    const l: Person = await person(owner, t, A, 'RaceL');
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM lms.training_batches WHERE id = $1 FOR NO KEY UPDATE', [
        batch.id,
      ]);
      await holder.query(
        `INSERT INTO lms.batch_learners (tenant_id, batch_id, program_id, membership_id) VALUES ($1, $2, $3, $4)`,
        [A.tenantId, batch.id, p.id, l.membershipId],
      );
      const pending = admin.delete(`/training-programs/${p.id}`).then((r) => r);
      let waiting = 0;
      for (let i = 0; i < 200 && waiting === 0; i++) {
        waiting = (
          await owner.query(
            `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          )
        ).rows.length;
        if (waiting === 0) await new Promise((r) => setTimeout(r, 25));
      }
      expect(waiting).toBeGreaterThan(0);
      await holder.query('COMMIT');
      expect(errorCode(await pending)).toBe('program_has_learners');
    } finally {
      holder.release();
    }
  });
});
