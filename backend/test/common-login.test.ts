// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import { deliverEmails, TestClient } from './client';
import { errorCode, ok } from './courses-helpers';
import {
  auditFailureInjection,
  blocked,
  type Clock,
  codeAt,
  createClock,
  enrol,
  hold,
  wrongCode,
} from './mfa-helpers';
import {
  type AuthFixture,
  createAuthFixture,
  createPlatformAdmin,
  setPassword,
  TEST_PASSWORD,
  testOwnerPool,
} from './support';

// COMMON SIGN-IN (docs/adr/0027-common-login.md): password (and second step) on the main address, no session there, the colleges listed only
// after full authentication, a one-time handoff code, the exchange on the college host. Time is the app's INJECTED clock.

const COMMON = 'localhost';

let owner: pg.Pool;
let t: TestApp; // enforcement off
let strict: TestApp; // enforcement on
let clock: Clock;

beforeAll(async () => {
  owner = testOwnerPool(4);
  clock = createClock();
  t = makeApp({ now: () => clock.now() });
  strict = makeApp({ env: { MFA_ENFORCEMENT: 'required' }, now: () => clock.now() });
  await t.app.ready();
  await strict.app.ready();
});
beforeEach(() => clock.reset());
afterAll(async () => {
  await t.close();
  await strict.close();
  await owner.end();
});

let n = 0;
const college = () =>
  createAuthFixture(owner, `cl-${++n}-${Math.random().toString(36).slice(2, 6)}`);

const value = async (sql: string, params: unknown[] = []) =>
  (await owner.query(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) =>
  Number((await value(sql, params))?.n ?? 0);
const sessions = (userId: string, tenantId?: string) =>
  count(
    `SELECT count(*) AS n FROM lms.sessions WHERE user_id = $1 AND revoked_at IS NULL
       AND ($2::uuid IS NULL OR tenant_id = $2)`,
    [userId, tenantId ?? null],
  );
const audits = (action: string, userId: string) =>
  count(
    `SELECT (SELECT count(*) FROM lms.audit_log WHERE action = $1 AND actor_user_id = $2)
          + (SELECT count(*) FROM lms.platform_audit_log WHERE action = $1 AND actor_user_id = $2) AS n`,
    [action, userId],
  );
const common = (app: TestApp = t) => new TestClient(app, COMMON);

/** The person belongs to a second college as well. */
async function alsoMemberOf(B: AuthFixture, userId: string, status = 'active', role = 'member') {
  await owner.query(
    `INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role, status) VALUES ($1, $2, $3, $4, $5)`,
    [newId(), B.tenantId, userId, role, status],
  );
}

function handoff(res: { json(): { redirectUrl: string } }) {
  const url = new URL(res.json().redirectUrl);
  return {
    url,
    host: url.host,
    code: url.searchParams.get('code') as string,
    nonce: new URLSearchParams(url.hash.slice(1)).get('n') as string,
  };
}

const signIn = (c: TestClient, email: string, password = TEST_PASSWORD) =>
  c.post('/auth/common/login', { email, password });
const choose = (c: TestClient, tenantId: string) => c.post('/auth/common/choose', { tenantId });
const exchange = (host: string, code: string, nonce: string, app: TestApp = t) =>
  new TestClient(app, host).post('/auth/handoff/exchange', { code, nonce });

describe('the happy paths', () => {
  it('a learner of ONE college: password, the list, the choice, the exchange: a session on the college host only', async () => {
    const A = await college();
    const c = common();
    const res = await signIn(c, A.memberEmail);
    expect(res.statusCode).toBe(200);
    expect(res.json().step).toBe('select');
    expect(res.json().colleges).toEqual([
      { id: A.tenantId, slug: A.slug, displayName: `Tenant ${A.slug}`, primaryColor: '#2563eb' },
    ]);
    // NO session anywhere, only the ticket cookie
    expect(c.sessionToken).toBeUndefined();
    expect(c.cookie('cl')).toBeDefined();
    expect(await sessions(A.memberUserId)).toBe(0);
    expect(await audits('auth.common_login_succeeded', A.memberUserId)).toBe(1);
    expect((await c.get('/auth/me')).statusCode).toBe(401);

    const chosen = await choose(c, A.tenantId);
    expect(chosen.statusCode).toBe(200);
    const h = handoff(chosen);
    // built from the registered slug and the base domain; the nonce travels in the fragment
    expect(h.url.origin).toBe(`http://${A.slug}.localhost`);
    expect(h.url.pathname).toBe('/auth/handoff');
    expect(h.url.search).toBe(`?code=${h.code}`);
    expect(h.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(c.cookie('cl')).toBeUndefined();
    expect(await audits('auth.handoff_issued', A.memberUserId)).toBe(1);

    const browser = new TestClient(t, A.host);
    const ex = await browser.post('/auth/handoff/exchange', { code: h.code, nonce: h.nonce });
    expect(ex.statusCode).toBe(200);
    expect(ex.json()).toMatchObject({
      user: { id: A.memberUserId },
      tenant: { id: A.tenantId, slug: A.slug },
      role: 'member',
    });
    expect(browser.sessionToken).toBeDefined();
    expect((await browser.get('/auth/me')).statusCode).toBe(200);
    expect(await sessions(A.memberUserId, A.tenantId)).toBe(1);
    expect(await audits('auth.handoff_exchanged', A.memberUserId)).toBe(1);
    expect(await audits('auth.login_succeeded', A.memberUserId)).toBe(1);
    // the session cookie is host-only (no Domain attribute) and httpOnly
    const set = ex.cookies.find((x) => x.name === 'sid');
    expect(set?.domain).toBeUndefined();
    expect(set?.httpOnly).toBe(true);
    // the common host never sees that session
    expect((await common().get('/auth/me')).statusCode).toBe(401);
  });

  it('the address of the college keeps the port of the common host the person is on (development: localhost:5173), and has none without one', async () => {
    const A = await college();
    // behind the dev proxy the Host header is the browser's own: the college is on the same port. APP_PUBLIC_PORT is unset here (as in a
    // developer's .env): the port must come from the request.
    const dev = new TestClient(t, 'localhost:5173');
    expect((await signIn(dev, A.memberEmail)).statusCode).toBe(200);
    const withPort = handoff(await choose(dev, A.tenantId));
    expect(withPort.url.origin).toBe(`http://${A.slug}.localhost:5173`);
    // another port, and the same code is NOT for the other port's host: only the numeric port is taken from the request
    const other = new TestClient(t, 'localhost:8080');
    expect((await signIn(other, A.memberEmail)).statusCode).toBe(200);
    expect(handoff(await choose(other, A.tenantId)).url.origin).toBe(
      `http://${A.slug}.localhost:8080`,
    );
    // no port in the Host (production behind the load balancer): none in the address
    const plain = common();
    expect((await signIn(plain, A.memberEmail)).statusCode).toBe(200);
    expect(handoff(await choose(plain, A.tenantId)).url.origin).toBe(`http://${A.slug}.localhost`);
  });

  it('a person in two colleges sees both (sorted), picks one, and gets only that one', async () => {
    const A = await college();
    const B = await college();
    await alsoMemberOf(B, A.memberUserId);
    await owner.query(
      `INSERT INTO lms.tenant_settings (id, tenant_id, key, value) VALUES ($1, $2, 'branding', $3)`,
      [
        newId(),
        B.tenantId,
        JSON.stringify({ displayName: 'Alpha Institute', primaryColor: '#B91C1C' }),
      ],
    );
    const c = common();
    const list = ok(await signIn(c, A.memberEmail)).colleges as {
      id: string;
      displayName: string;
      primaryColor: string;
    }[];
    expect(list.map((x) => x.displayName)).toEqual([`Tenant ${A.slug}`, 'Alpha Institute'].sort());
    expect(list.find((x) => x.id === B.tenantId)).toMatchObject({ primaryColor: '#b91c1c' });
    // the page can be reloaded before a choice
    expect(ok(await c.get('/auth/common/colleges')).colleges).toHaveLength(2);
    const h = handoff(await choose(c, B.tenantId));
    expect(h.host).toBe(`${B.slug}.localhost`);
    const ex = await exchange(B.host, h.code, h.nonce);
    expect(ex.statusCode).toBe(200);
    expect(ex.json().tenant.id).toBe(B.tenantId);
    expect(await sessions(A.memberUserId, A.tenantId)).toBe(0);
    // the ticket is used up
    expect((await choose(c, A.tenantId)).statusCode).toBe(401);
  });

  it('nobody to list: a person with no college gets an empty list after authentication, and nothing to choose', async () => {
    const A = await college();
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'removed' WHERE user_id = $1`, [
      A.memberUserId,
    ]);
    const c = common();
    const res = await signIn(c, A.memberEmail);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ step: 'select', colleges: [] });
    const r = await choose(c, A.tenantId);
    expect(r.statusCode).toBe(404);
    expect(errorCode(r)).toBe('college_not_found');
    expect(
      await count('SELECT count(*) AS n FROM lms.auth_handoff_codes WHERE user_id = $1', [
        A.memberUserId,
      ]),
    ).toBe(0);
  });

  it('pending, suspended and removed members may not enter; a suspended college is not listed', async () => {
    const A = await college();
    const person = A.memberUserId;
    const B = await college();
    const C = await college();
    const D = await college();
    await alsoMemberOf(B, person, 'pending');
    await alsoMemberOf(C, person, 'suspended');
    await alsoMemberOf(D, person, 'active');
    await owner.query(`UPDATE lms.tenants SET status = 'suspended' WHERE id = $1`, [D.tenantId]);
    const c = common();
    const list = ok(await signIn(c, A.memberEmail)).colleges as { id: string }[];
    expect(list.map((x) => x.id)).toEqual([A.tenantId]);
    for (const X of [B, C, D]) {
      const r = await choose(c, X.tenantId);
      expect(r.statusCode, X.slug).toBe(404);
    }
    // the refusals wrote nothing and kept the ticket: the allowed college still works
    expect((await choose(c, A.tenantId)).statusCode).toBe(200);
  });
});

describe('no information leaks before authentication', () => {
  it('an unknown email, a wrong password, a platform administrator and a locked account answer identically', async () => {
    const A = await college();
    const root = await createPlatformAdmin(owner, `root-${n}@platform.test`);
    const answers = [];
    for (const [email, password] of [
      ['nobody@nowhere.test', TEST_PASSWORD],
      [A.memberEmail, 'a wrong password entirely'],
      [root.email, TEST_PASSWORD], // right password, but platform administrators sign in on the admin host only
      [root.email, 'a wrong password entirely'],
    ] as const) {
      const c = common();
      const res = await signIn(c, email, password);
      answers.push({ status: res.statusCode, body: res.json(), cookies: [...c.cookies.keys()] });
    }
    for (const a of answers) {
      expect(a.status).toBe(401);
      expect(a.body.error.code).toBe('invalid_credentials');
      expect(a.cookies).toEqual([]);
    }
    expect(new Set(answers.map((a) => a.body.error.message)).size).toBe(1);
    // the platform administrator got no ticket and no session of any kind
    expect(
      await count('SELECT count(*) AS n FROM lms.auth_common_tickets WHERE user_id = $1', [
        root.userId,
      ]),
    ).toBe(0);
    expect(await sessions(root.userId)).toBe(0);
    // ... while the admin host still lets them in (the common host did not weaken it)
    expect(
      (await new TestClient(t, 'admin.localhost').login(root.email, TEST_PASSWORD)).statusCode,
    ).toBe(200);
  });

  it('wrong passwords count towards the SAME lockout as every other sign-in', async () => {
    const A = await college();
    for (let i = 0; i < 10; i++) await signIn(common(), A.memberEmail, `wrong password ${i}`);
    // locked: even the right password is refused, on the common host and on the college host
    expect((await signIn(common(), A.memberEmail)).statusCode).toBe(401);
    expect((await new TestClient(t, A.host).login(A.memberEmail, TEST_PASSWORD)).statusCode).toBe(
      401,
    );
    await setPassword(owner, A.memberUserId); // an unlock
    expect((await signIn(common(), A.memberEmail)).statusCode).toBe(200);
  });

  it('no list, no choice and no exchange without the proof of a finished sign-in', async () => {
    const A = await college();
    const c = common();
    expect((await c.get('/auth/common/colleges')).statusCode).toBe(401);
    expect((await choose(c, A.tenantId)).statusCode).toBe(401);
    const forged = new TestClient(t, COMMON);
    forged.cookies.set('cl', 'A'.repeat(43));
    expect((await forged.get('/auth/common/colleges')).statusCode).toBe(401);
    expect((await exchange(A.host, 'B'.repeat(43), 'C'.repeat(43))).statusCode).toBe(401);
  });

  it('the common routes exist on the common host only, and the college routes do not exist there', async () => {
    const A = await college();
    expect((await signIn(new TestClient(t, A.host), A.memberEmail)).statusCode).toBe(404);
    expect((await signIn(new TestClient(t, 'admin.localhost'), A.memberEmail)).statusCode).toBe(
      404,
    );
    expect((await new TestClient(t, A.host).get('/auth/common/colleges')).statusCode).toBe(404);
    // the college sign-in on the common host would be an admin-host sign-in: it is a 404
    expect((await common().login(A.memberEmail, TEST_PASSWORD)).statusCode).toBe(404);
    expect((await exchange(COMMON, 'B'.repeat(43), 'C'.repeat(43))).statusCode).toBe(404);
    expect((await exchange('admin.localhost', 'B'.repeat(43), 'C'.repeat(43))).statusCode).toBe(
      404,
    );
    // an unknown college host stays a 404 college
    expect((await exchange('nosuch.localhost', 'B'.repeat(43), 'C'.repeat(43))).statusCode).toBe(
      404,
    );
  });
});

describe('the handoff code', () => {
  async function issue(A: AuthFixture, email = A.memberEmail, app = t) {
    const c = common(app);
    ok(await signIn(c, email));
    return handoff(await choose(c, A.tenantId));
  }

  it("a code for college A is refused on college B's host (and is still good on A's)", async () => {
    const A = await college();
    const B = await college();
    await alsoMemberOf(B, A.memberUserId);
    const h = await issue(A);
    const wrong = await exchange(B.host, h.code, h.nonce);
    expect(wrong.statusCode).toBe(401);
    expect(errorCode(wrong)).toBe('handoff_invalid');
    expect(await sessions(A.memberUserId)).toBe(0);
    expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(200);
  });

  it('a used code is refused', async () => {
    const A = await college();
    const h = await issue(A);
    expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(200);
    const again = await exchange(A.host, h.code, h.nonce);
    expect(again.statusCode).toBe(401);
    expect(await sessions(A.memberUserId)).toBe(1);
  });

  it('an expired code is refused: good at 59 s, gone at 60 s', async () => {
    const A = await college();
    const early = await issue(A);
    clock.advance(59);
    expect((await exchange(A.host, early.code, early.nonce)).statusCode).toBe(200);
    clock.reset();
    const late = await issue(A);
    clock.advance(60);
    expect((await exchange(A.host, late.code, late.nonce)).statusCode).toBe(401);
    expect(await sessions(A.memberUserId)).toBe(1);
  });

  it('an expired ticket cannot choose (10 minutes)', async () => {
    const A = await college();
    const c = common();
    ok(await signIn(c, A.memberEmail));
    clock.advance(10 * 60);
    expect((await choose(c, A.tenantId)).statusCode).toBe(401);
  });

  it('the nonce is part of the proof: the code alone is not enough, and a stranger cannot burn it', async () => {
    const A = await college();
    const h = await issue(A);
    const stranger = await exchange(A.host, h.code, 'Z'.repeat(43));
    expect(stranger.statusCode).toBe(401);
    expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(200);
  });

  it('TWO exchanges of one code at once: exactly one session (held lock)', async () => {
    const A = await college();
    const h = await issue(A);
    const other = await hold(owner);
    try {
      await other.q('SELECT 1 FROM lms.user_credentials WHERE user_id = $1 FOR UPDATE', [
        A.memberUserId,
      ]);
      const running = [0, 1].map(() => exchange(A.host, h.code, h.nonce));
      await blocked(owner, '%auth_handoff_exchange%', 2);
      await other.commit();
      const results = await Promise.all(running);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401]);
    } finally {
      await other.commit();
    }
    expect(await sessions(A.memberUserId)).toBe(1);
    expect(await audits('auth.handoff_exchanged', A.memberUserId)).toBe(1);
  });

  it('a membership suspended or removed after the choice cannot hand off', async () => {
    for (const status of ['suspended', 'removed']) {
      const A = await college();
      const h = await issue(A);
      await owner.query(`UPDATE lms.tenant_memberships SET status = $2 WHERE user_id = $1`, [
        A.memberUserId,
        status,
      ]);
      expect((await exchange(A.host, h.code, h.nonce)).statusCode, status).toBe(401);
      expect(await sessions(A.memberUserId), status).toBe(0);
    }
  });

  it('a college suspended after the choice cannot be entered', async () => {
    const A = await college();
    const h = await issue(A);
    await owner.query(`UPDATE lms.tenants SET status = 'suspended' WHERE id = $1`, [A.tenantId]);
    // (the app's tenant cache may still say active for a while: then the database answers; otherwise it is the 404 college)
    expect([401, 404]).toContain((await exchange(A.host, h.code, h.nonce)).statusCode);
    expect(await sessions(A.memberUserId)).toBe(0);
    // the database function on its own refuses too
    const direct = await owner.query(
      `SELECT r_status FROM lms.auth_handoff_exchange(sha256(convert_to($1, 'UTF8')), sha256(convert_to($2, 'UTF8')), $3::uuid, $4::uuid, sha256(convert_to('x', 'UTF8')), 100, 100, NULL, NULL, $5::uuid, $6::uuid, false, now())`,
      [h.code, h.nonce, A.tenantId, newId(), newId(), newId()],
    );
    expect(direct.rows[0].r_status).toBe('invalid');
  });

  it('a locked account cannot hand off (the lock is read under the credential row lock)', async () => {
    const A = await college();
    const h = await issue(A);
    await owner.query(
      `UPDATE lms.user_credentials SET locked_until = now() + interval '1 hour' WHERE user_id = $1`,
      [A.memberUserId],
    );
    expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(401);
    expect(await sessions(A.memberUserId)).toBe(0);
  });

  it('an erased account cannot sign in or hand off', async () => {
    const A = await college();
    const h = await issue(A);
    await owner.query(`UPDATE lms.users SET erased_at = now() WHERE id = $1`, [A.memberUserId]);
    expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(401);
    expect(await sessions(A.memberUserId)).toBe(0);
    expect((await signIn(common(), A.memberEmail)).statusCode).toBe(401);
  });

  it('only hashes are stored: the code, the nonce and the ticket appear nowhere in the database', async () => {
    const A = await college();
    const c = common();
    ok(await signIn(c, A.memberEmail));
    const ticket = c.cookie('cl') as string;
    const h = handoff(await choose(c, A.tenantId));
    await exchange(A.host, h.code, h.nonce);
    const dump = await owner.query(`
      SELECT row_to_json(x)::text AS x FROM lms.auth_handoff_codes x
      UNION ALL SELECT row_to_json(x)::text FROM lms.auth_common_tickets x
      UNION ALL SELECT metadata::text FROM lms.audit_log
      UNION ALL SELECT metadata::text FROM lms.platform_audit_log
      UNION ALL SELECT params::text FROM lms.email_outbox
      UNION ALL SELECT payload::text FROM lms.jobs`);
    const text = dump.rows.map((r) => r.x as string).join('\n');
    for (const secret of [ticket, h.code, h.nonce, TEST_PASSWORD]) {
      expect(text.includes(secret)).toBe(false);
    }
  });
});

describe('failure injection: nothing is left behind', () => {
  it('an audit row that cannot be written undoes the choice and the exchange', async () => {
    const A = await college();
    const inject = await auditFailureInjection(owner, 'cl_audit');
    try {
      const c = common();
      ok(await signIn(c, A.memberEmail));
      await inject.arm(true);
      const failed = await choose(c, A.tenantId);
      expect(failed.statusCode).toBe(500);
      await inject.arm(false);
      expect(
        await count('SELECT count(*) AS n FROM lms.auth_handoff_codes WHERE user_id = $1', [
          A.memberUserId,
        ]),
      ).toBe(0);
      expect(
        await count(
          'SELECT count(*) AS n FROM lms.auth_common_tickets WHERE user_id = $1 AND used_at IS NOT NULL',
          [A.memberUserId],
        ),
      ).toBe(0);
      // the ticket still works: the failed choice used nothing up
      const h = handoff(await choose(c, A.tenantId));
      await inject.arm(true);
      const ex = await exchange(A.host, h.code, h.nonce);
      expect(ex.statusCode).toBe(500);
      await inject.arm(false);
      expect(await sessions(A.memberUserId)).toBe(0);
      expect(
        await count(
          'SELECT count(*) AS n FROM lms.auth_handoff_codes WHERE user_id = $1 AND used_at IS NOT NULL',
          [A.memberUserId],
        ),
      ).toBe(0);
      expect((await exchange(A.host, h.code, h.nonce)).statusCode).toBe(200);
    } finally {
      await inject.drop();
    }
  });
});

describe('the second step', () => {
  it('an enrolled administrator: the password gives a challenge and NO ticket; the code gives the ticket; the session is marked verified', async () => {
    const A = await college();
    const who = await enrol(strict, owner, clock, { host: A.host, email: A.adminEmail });
    const c = common(strict);
    const first = await signIn(c, A.adminEmail);
    expect(first.statusCode).toBe(202);
    expect(first.json()).toEqual({ step: 'totp' });
    expect(c.cookie('mfa')).toBeDefined();
    expect(c.cookie('cl')).toBeUndefined();
    // nothing is revealed or issued before the code
    expect((await c.get('/auth/common/colleges')).statusCode).toBe(401);
    expect((await choose(c, A.tenantId)).statusCode).toBe(401);

    const bad = await c.post('/auth/common/mfa/verify', { code: wrongCode(who.secret, clock) });
    expect(bad.statusCode).toBe(401);
    expect(errorCode(bad)).toBe('mfa_invalid_code');
    const done = await c.post('/auth/common/mfa/verify', { code: codeAt(who.secret, clock) });
    expect(done.statusCode).toBe(200);
    expect(done.json().colleges.map((x: { id: string }) => x.id)).toEqual([A.tenantId]);
    expect(c.cookie('mfa')).toBeUndefined();
    expect(c.cookie('cl')).toBeDefined();
    expect(await sessions(A.adminUserId)).toBe(1); // only the enrolment's own

    const h = handoff(await choose(c, A.tenantId));
    const browser = new TestClient(strict, A.host);
    const ex = await browser.post('/auth/handoff/exchange', { code: h.code, nonce: h.nonce });
    expect(ex.statusCode).toBe(200);
    expect(ex.json().role).toBe('institution_admin');
    const row = await value(
      'SELECT mfa_verified_at FROM lms.sessions WHERE token_hash = (SELECT token_hash FROM lms.sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1)',
      [A.adminUserId],
    );
    expect(row.mfa_verified_at).not.toBeNull();
    // a step-up route needs no second prompt: the verification carried over
    expect((await browser.post('/me/mfa/recovery-codes')).statusCode).toBe(200);
  });

  it('a recovery code is the second step too', async () => {
    const A = await college();
    const who = await enrol(strict, owner, clock, { host: A.host, email: A.adminEmail });
    const c = common(strict);
    await signIn(c, A.adminEmail);
    const done = await c.post('/auth/common/mfa/verify', { recoveryCode: who.recoveryCodes[0] });
    expect(done.statusCode).toBe(200);
    expect(c.cookie('cl')).toBeDefined();
    // used once
    const c2 = common(strict);
    await signIn(c2, A.adminEmail);
    expect(
      (await c2.post('/auth/common/mfa/verify', { recoveryCode: who.recoveryCodes[0] })).statusCode,
    ).toBe(401);
  });

  it('an enrolled person cannot skip it: a ticket without the factor chooses nothing and a code without it exchanges nothing', async () => {
    const A = await college();
    await enrol(strict, owner, clock, { host: A.host, email: A.adminEmail });
    // a ticket as the password step alone would have made it (the database refuses to make one: forged here by the owner)
    const raw = 'T'.repeat(43);
    await owner.query(
      `INSERT INTO lms.auth_common_tickets (id, token_hash, user_id, mfa_verified_at, created_at, expires_at)
       VALUES ($1, sha256(convert_to($2, 'UTF8')), $3, NULL, now(), now() + interval '10 minutes')`,
      [newId(), raw, A.adminUserId],
    );
    const direct = await owner.query(
      `SELECT lms.common_ticket_direct($1, $2, $3, 600, NULL, $4, false, now()) AS ok`,
      [newId(), Buffer.alloc(32, 7), A.adminUserId, newId()],
    );
    expect(direct.rows[0].ok).toBe(false); // the database itself refuses a ticket without the second step
    // choose with the real hash of that ticket: refused
    const hashed = (
      await owner.query(
        `SELECT token_hash FROM lms.auth_common_tickets WHERE user_id = $1 AND mfa_verified_at IS NULL`,
        [A.adminUserId],
      )
    ).rows[0].token_hash as Buffer;
    const chosen = await owner.query(
      `SELECT r_status FROM lms.common_choose($1, $2, $3, $4, $5, 60, NULL, $6, true, now())`,
      [hashed, A.tenantId, newId(), Buffer.alloc(32, 1), Buffer.alloc(32, 2), newId()],
    );
    expect(chosen.rows[0].r_status).toBe('denied');
    // a handoff code without the verification (forged by the owner)
    const code = 'K'.repeat(43);
    const nonce = 'N'.repeat(43);
    await owner.query(
      `INSERT INTO lms.auth_handoff_codes (id, code_hash, nonce_hash, user_id, tenant_id, mfa_verified_at, created_at, expires_at)
       SELECT $1, sha256(convert_to($2, 'UTF8')), sha256(convert_to($3, 'UTF8')), $4, $5, NULL, now(), now() + interval '1 minute'`,
      [newId(), code, nonce, A.adminUserId, A.tenantId],
    );
    // (the application hashes with hashToken = sha256 of the token text, the same as above)
    const ex = await exchange(A.host, code, nonce, strict);
    expect(ex.statusCode).toBe(401);
    expect(await sessions(A.adminUserId)).toBe(1); // only the enrolment's own
  });

  it('a challenge of the common host is useless on a college host, and the other way round', async () => {
    const A = await college();
    const who = await enrol(strict, owner, clock, { host: A.host, email: A.adminEmail });
    const c = common(strict);
    await signIn(c, A.adminEmail);
    const onCollege = new TestClient(strict, A.host);
    onCollege.cookies.set('mfa', c.cookie('mfa') as string);
    const r = await onCollege.post('/auth/mfa/verify', { code: codeAt(who.secret, clock) });
    expect(r.statusCode).toBe(401);
    expect(errorCode(r)).toBe('mfa_challenge_invalid');
    expect(await sessions(A.adminUserId)).toBe(1);
    // the other direction
    const viaCollege = new TestClient(strict, A.host);
    expect((await viaCollege.login(A.adminEmail, TEST_PASSWORD)).statusCode).toBe(202);
    const onCommon = common(strict);
    onCommon.cookies.set('mfa', viaCollege.cookie('mfa') as string);
    const r2 = await onCommon.post('/auth/common/mfa/verify', { code: codeAt(who.secret, clock) });
    expect(r2.statusCode).toBe(401);
    // the genuine common challenge still works after both failures
    const done = await c.post('/auth/common/mfa/verify', { code: codeAt(who.secret, clock) });
    expect(done.statusCode).toBe(200);
  });

  it('the code lockout is the same counter as everywhere: 5 wrong codes lock it, also for the college sign-in', async () => {
    const A = await college();
    const who = await enrol(strict, owner, clock, { host: A.host, email: A.adminEmail });
    // one wrong code on each of five challenges (a challenge allows five tries of its own)
    for (let i = 0; i < 5; i++) {
      const c = common(strict);
      await signIn(c, A.adminEmail);
      const r = await c.post('/auth/common/mfa/verify', { code: wrongCode(who.secret, clock) });
      expect(r.statusCode).toBe(401);
    }
    const c = common(strict);
    await signIn(c, A.adminEmail);
    const locked = await c.post('/auth/common/mfa/verify', { code: codeAt(who.secret, clock) });
    expect(locked.statusCode).toBe(429);
    expect(locked.headers['retry-after']).toBeDefined();
    const viaCollege = new TestClient(strict, A.host);
    await viaCollege.login(A.adminEmail, TEST_PASSWORD);
    expect(
      (await viaCollege.post('/auth/mfa/verify', { code: codeAt(who.secret, clock) })).statusCode,
    ).toBe(429);
  });

  it('an administrator who has not enrolled gets the enrolment link of their college, and no ticket', async () => {
    const A = await college();
    const c = common(strict);
    const res = await signIn(c, A.adminEmail);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ step: 'enrol_email' });
    expect(c.cookies.size).toBe(0);
    await deliverEmails(strict);
    const mail = strict.mailer.sent.find((m) => m.to === A.adminEmail);
    expect(mail?.text).toContain(`http://${A.slug}.localhost`);
    expect(mail?.text).toMatch(/\/mfa\/enrol\?token=/);
    expect(
      await count('SELECT count(*) AS n FROM lms.auth_common_tickets WHERE user_id = $1', [
        A.adminUserId,
      ]),
    ).toBe(0);
    // with enforcement off the same person simply gets a ticket
    expect((await signIn(common(), A.adminEmail)).statusCode).toBe(200);
  });

  it('an administrator of one college and a member of another is asked for the factor whichever college they pick', async () => {
    const A = await college();
    const B = await college();
    await alsoMemberOf(B, A.adminUserId);
    const res = await signIn(common(strict), A.adminEmail);
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ step: 'enrol_email' });
  });
});

describe('retention and the database functions', () => {
  it('tickets and handoff codes are purged a day after they expired, by the existing purge', async () => {
    const A = await college();
    const old = newId();
    await owner.query(
      `INSERT INTO lms.auth_common_tickets (id, token_hash, user_id, created_at, expires_at)
       VALUES ($1, sha256('old'), $2, now() - interval '3 days', now() - interval '2 days'),
              ($3, sha256('new'), $2, now(), now() + interval '10 minutes')`,
      [old, A.memberUserId, newId()],
    );
    await owner.query(
      `INSERT INTO lms.auth_handoff_codes (id, code_hash, nonce_hash, user_id, tenant_id, created_at, expires_at)
       VALUES ($1, sha256('c1'), sha256('n1'), $2, $3, now() - interval '3 days', now() - interval '2 days'),
              ($4, sha256('c2'), sha256('n2'), $2, $3, now(), now() + interval '1 minute')`,
      [newId(), A.memberUserId, A.tenantId, newId()],
    );
    const handler = t.app.modules.handlers['auth.purge_tokens'];
    await handler!.run(
      {},
      {
        jobId: newId(),
        queue: 'auth.purge_tokens',
        tenantId: null,
        attempt: 1,
        maxAttempts: 1,
        signal: new AbortController().signal,
      },
    );
    expect(
      await count('SELECT count(*) AS n FROM lms.auth_common_tickets WHERE user_id = $1', [
        A.memberUserId,
      ]),
    ).toBe(1);
    expect(
      await count('SELECT count(*) AS n FROM lms.auth_handoff_codes WHERE user_id = $1', [
        A.memberUserId,
      ]),
    ).toBe(1);
  });

  it('the database refuses a ticket for a platform administrator and for an administrator under enforcement', async () => {
    const A = await college();
    const root = await createPlatformAdmin(owner, `root-fn-${n}@platform.test`);
    const direct = (userId: string, requireMfa: boolean) =>
      owner
        .query(`SELECT lms.common_ticket_direct($1, $2, $3, 600, NULL, $4, $5, now()) AS ok`, [
          newId(),
          Buffer.alloc(32, newId().charCodeAt(0)),
          userId,
          newId(),
          requireMfa,
        ])
        .then((r) => r.rows[0].ok as boolean);
    expect(await direct(root.userId, false)).toBe(false);
    expect(await direct(A.adminUserId, true)).toBe(false);
    expect(await direct(A.adminUserId, false)).toBe(true);
  });
});
