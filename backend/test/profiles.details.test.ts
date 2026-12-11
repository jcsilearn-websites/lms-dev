// biome-ignore-all lint/style/noNonNullAssertion: test fixtures
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import {
  errorCode,
  type Json,
  loginAs,
  ok,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 18: the optional professional details of a profile, their completeness, and who may see them (ADR 0038).

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let adminB: TestClient;
let st: Structure;
let e: Exam;

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'pd-a');
  B = await createAuthFixture(owner, 'pd-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  adminB = await loginAs(t, B.host, B.adminEmail);
  st = await structure(admin);
  e = await exam(owner, t, A, admin, st, 2);
  // the learners and the instructor get an identity profile set by the college
  for (const [i, l] of e.learners.entries()) {
    ok(
      await admin.patch(`/members/${l.userId}/profile`, {
        profileType: 'student',
        registerNumber: `PD${i}`,
        batchId: st.batchId,
        sectionId: st.sectionA,
        phone: '+91 98765 43210',
      }),
    );
  }
  ok(
    await admin.patch(`/members/${e.instructor.userId}/profile`, {
      profileType: 'faculty',
      employeeId: 'EMP9',
      designation: 'Professor',
      departmentId: st.deptId,
    }),
  );
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const mine = (c: TestClient) => c.get('/me/profile/details');
const save = (c: TestClient, body: unknown) => c.request('PATCH', '/me/profile/details', { body });

describe('the member writes their own details', () => {
  it('starts empty, with the required fields named when missing, then saves and reads back', async () => {
    const l = e.learners[0]!;
    const before = ok(await mine(l.client));
    expect(before.details.skills).toEqual([]);
    expect(before.details.visibleToStaff).toBe(true);
    expect(before.completeness.requiredMissing).toEqual([]);
    const r = ok(
      await save(l.client, {
        githubUrl: 'https://github.com/someone',
        skills: ['SQL', ' sql ', 'Python'],
        careerGoal: 'Data engineer',
        currentYear: 3,
      }),
    );
    expect(r.details.githubUrl).toBe('https://github.com/someone');
    expect(r.details.skills).toEqual(['SQL', 'Python']);
    expect(r.completeness.percent).toBeGreaterThan(before.completeness.percent);
    // a second save keeps what it does not mention and clears what is null
    const r2 = ok(await save(l.client, { careerGoal: null, about: 'Hello' }));
    expect(r2.details.githubUrl).toBe('https://github.com/someone');
    expect(r2.details.careerGoal).toBeNull();
    expect(r2.details.about).toBe('Hello');
  });

  it('refuses a link that is not https, a bad address, an ORCID that does not fit, and too many skills', async () => {
    const l = e.learners[0]!;
    for (const body of [
      { linkedinUrl: 'http://example.org/x' },
      { githubUrl: 'javascript:alert(1)' },
      { personalEmail: 'not-an-address' },
      { orcid: '1234' },
      { skills: Array.from({ length: 16 }, (_, i) => `s${i}`) },
      { currentYear: 12 },
    ]) {
      const res = await save(l.client, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(errorCode(await save(l.client, {}))).toBe('nothing_to_update');
  });

  it('changes the phone of the identity profile and audits the field NAMES, never the values', async () => {
    const l = e.learners[1]!;
    ok(
      await save(l.client, {
        phone: '+91 91234 56789',
        personalEmail: 'private.person@example.org',
      }),
    );
    const rows = await owner.query(
      `select action, metadata::text as m from lms.audit_log where tenant_id = $1 and action = 'profile.details_updated' order by created_at desc limit 1`,
      [A.tenantId],
    );
    expect(rows.rows[0].m).toContain('personalEmail');
    expect(rows.rows[0].m).not.toContain('private.person');
    expect(rows.rows[0].m).not.toContain('91234');
    const own = ok(await mine(l.client));
    expect(own.profile.phone).toBe('+91 91234 56789');
  });

  it("a member's details never reach another college", async () => {
    const res = await adminB.get(`/members/${e.learners[0]!.userId}/profile/card`);
    expect(res.statusCode).toBe(404);
  });
});

describe('who sees a profile card', () => {
  it('the instructor of the class sees a learner of it, with the audit entry, and not the hidden phone', async () => {
    const l = e.learners[0]!;
    ok(await save(l.client, { personalEmail: 'visible@example.org', visibleToStaff: true }));
    const card = ok(
      await e.instructor.client.get(`/offerings/${e.offeringId}/participants/${l.userId}/profile`),
    );
    expect(card.registerNumber).toBe('PD0');
    expect(card.phone).toBe('+91 98765 43210');
    expect(card.details.personalEmail).toBe('visible@example.org');
    expect(card.displayName).toBeTruthy();
    const logged = await owner.query(
      `select count(*)::int as n from lms.audit_log where tenant_id = $1 and action = 'profile.viewed' and actor_user_id = $2`,
      [A.tenantId, e.instructor.userId],
    );
    expect(logged.rows[0].n).toBeGreaterThanOrEqual(1);
    // the learner switches the private contact details off: staff no longer see them, the rest stays
    ok(await save(l.client, { visibleToStaff: false }));
    const hidden = ok(
      await e.instructor.client.get(`/offerings/${e.offeringId}/participants/${l.userId}/profile`),
    );
    expect(hidden.phone).toBeNull();
    expect(hidden.details.personalEmail).toBeNull();
    expect(hidden.registerNumber).toBe('PD0');
    // and the owner still sees their own
    expect(ok(await mine(l.client)).details.personalEmail).toBe('visible@example.org');
  });

  it('the assistant sees it too; another learner of the class does not; an outsider gets 404', async () => {
    const l = e.learners[0]!;
    expect(
      (await e.assistant.client.get(`/offerings/${e.offeringId}/participants/${l.userId}/profile`))
        .statusCode,
    ).toBe(200);
    const peer = await e.learners[1]!.client.get(
      `/offerings/${e.offeringId}/participants/${l.userId}/profile`,
    );
    expect(peer.statusCode).toBe(403);
    const stranger = await person(owner, t, A, 'Stranger');
    const res = await stranger.client.get(
      `/offerings/${e.offeringId}/participants/${l.userId}/profile`,
    );
    expect(res.statusCode).toBe(404);
    expect(errorCode(res)).toBe('offering_not_found');
  });

  it('an instructor cannot see a person who does not learn in that class, nor an instructor colleague', async () => {
    const unrelated = await person(owner, t, A, 'Unrelated');
    const res = await e.instructor.client.get(
      `/offerings/${e.offeringId}/participants/${unrelated.userId}/profile`,
    );
    expect(res.statusCode).toBe(404);
    expect(errorCode(res)).toBe('participant_not_found');
    const self = await e.instructor.client.get(
      `/offerings/${e.offeringId}/participants/${e.instructor.userId}/profile`,
    );
    expect(self.statusCode).toBe(404);
  });

  it('the institution administrator reads any member, and a learner cannot use that route', async () => {
    const l = e.learners[0]!;
    const card: Json = ok(await admin.get(`/members/${l.userId}/profile/card`));
    expect(card.profileType).toBe('student');
    expect(card.departmentName).toBe('Computing');
    expect((await l.client.get(`/members/${e.learners[1]!.userId}/profile/card`)).statusCode).toBe(
      403,
    );
    expect((await e.instructor.client.get(`/members/${l.userId}/profile/card`)).statusCode).toBe(
      403,
    );
  });
});
