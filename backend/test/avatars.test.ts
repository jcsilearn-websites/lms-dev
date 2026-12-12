// biome-ignore-all lint/style/noNonNullAssertion: test fixtures
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeWebp } from '../src/modules/avatars/__tests__/fake-webp';
import { makeApp, type TestApp } from './app';
import { errorCode, loginAs, ok } from './courses-helpers';
import { addMember } from './fixtures';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 19: profile photos (ADR 0041): who may set one, what is accepted, who may see it, what is audited.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
const b64 = (b: Buffer) => b.toString('base64');

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp();
  A = await createAuthFixture(owner, 'av-a');
  B = await createAuthFixture(owner, 'av-b');
  await t.app.ready();
});
afterAll(async () => {
  await t.app.close();
  await owner.end();
});

describe('profile photos', () => {
  it('has none at first; a valid photo gets a versioned URL, is served with safe headers and replaces cleanly', async () => {
    const me = await addMember(owner, A.tenantId, 'av-one@example.test');
    const c = await loginAs(t, A.host, me.email);
    expect(ok(await c.get('/me/avatar'))).toEqual({ url: null, version: null });

    const set = ok(await c.put('/me/avatar', { image: b64(fakeWebp({ width: 256 })) }));
    expect(set.version).toBe(1);
    expect(set.url).toBe(`/api/users/${me.userId}/avatar?v=1`);

    const img = await c.get(`/users/${me.userId}/avatar`);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['cache-control']).toContain('private');
    expect(img.rawPayload.length).toBe(400);
    const again = await c.get(`/users/${me.userId}/avatar`, {
      headers: { 'if-none-match': String(img.headers.etag) },
    });
    expect(again.statusCode).toBe(304);

    const second = ok(
      await c.put('/me/avatar', { image: b64(fakeWebp({ width: 128, size: 500 })) }),
    );
    expect(second.version).toBe(2);
    expect(ok(await c.get('/me/avatar')).version).toBe(2);

    // both changes are in the college's audit log, with no image in them
    const rows = await owner.query(
      `SELECT action, metadata::text AS m FROM lms.audit_log WHERE tenant_id = $1 AND target_id = $2 AND action LIKE 'profile.photo_%' ORDER BY created_at`,
      [A.tenantId, me.userId],
    );
    expect(rows.rows.map((r) => r.action)).toEqual([
      'profile.photo_changed',
      'profile.photo_changed',
    ]);
    expect(rows.rows.every((r) => r.m.length < 60)).toBe(true);
  });

  it('refuses what is not a square WebP of at most 200 KB (400 avatar_invalid)', async () => {
    const me = await addMember(owner, A.tenantId, 'av-two@example.test');
    const c = await loginAs(t, A.host, me.email);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(300),
    ]);
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg"><script>1</script>${' '.repeat(200)}</svg>`,
    );
    for (const body of [
      b64(png),
      b64(svg),
      b64(fakeWebp({ width: 256, height: 200 })),
      b64(fakeWebp({ width: 700 })),
      b64(fakeWebp({ width: 256, size: 200 * 1024 + 1 })),
      `${'!'.repeat(150)}`,
    ]) {
      const res = await c.put('/me/avatar', { image: body });
      expect(res.statusCode, body.slice(0, 20)).toBe(400);
      expect(errorCode(res)).toMatch(/avatar_invalid|validation_error/);
    }
    expect(ok(await c.get('/me/avatar')).url).toBeNull();
  });

  it('is visible to members of the same college only; another college and signed-out callers get nothing', async () => {
    const owner1 = await addMember(owner, A.tenantId, 'av-three@example.test');
    const peer = await addMember(owner, A.tenantId, 'av-peer@example.test');
    const outsider = await addMember(owner, B.tenantId, 'av-out@example.test');
    const c1 = await loginAs(t, A.host, owner1.email);
    const cPeer = await loginAs(t, A.host, peer.email);
    const cOut = await loginAs(t, B.host, outsider.email);
    ok(await c1.put('/me/avatar', { image: b64(fakeWebp({ width: 256 })) }));
    expect((await cPeer.get(`/users/${owner1.userId}/avatar`)).statusCode).toBe(200);
    const out = await cOut.get(`/users/${owner1.userId}/avatar`);
    expect(out.statusCode).toBe(404);
    expect(errorCode(out)).toBe('avatar_not_found');
    const anon = await t.app.inject({
      method: 'GET',
      url: `/api/users/${owner1.userId}/avatar`,
      headers: { host: A.host },
    });
    expect(anon.statusCode).toBe(401);
    // nobody can change or remove somebody else's photo: the routes only know "me"
    ok(await cPeer.delete('/me/avatar'));
    expect((await cPeer.get(`/users/${owner1.userId}/avatar`)).statusCode).toBe(200);
  });

  it('removing returns to no photo, audited once, and the image is gone', async () => {
    const me = await addMember(owner, A.tenantId, 'av-four@example.test');
    const c = await loginAs(t, A.host, me.email);
    ok(await c.put('/me/avatar', { image: b64(fakeWebp({ width: 256 })) }));
    expect(ok(await c.delete('/me/avatar'))).toEqual({ url: null, version: null });
    expect((await c.get(`/users/${me.userId}/avatar`)).statusCode).toBe(404);
    ok(await c.delete('/me/avatar')); // a second removal is not an error and writes no second audit row
    const rows = await owner.query(
      `SELECT action FROM lms.audit_log WHERE tenant_id = $1 AND target_id = $2 AND action = 'profile.photo_removed'`,
      [A.tenantId, me.userId],
    );
    expect(rows.rowCount).toBe(1);
  });

  it('a member who is no longer active in the college is not shown (the policy, not the service)', async () => {
    const a = await addMember(owner, A.tenantId, 'av-five@example.test');
    const b = await addMember(owner, A.tenantId, 'av-six@example.test');
    const ca = await loginAs(t, A.host, a.email);
    const cb = await loginAs(t, A.host, b.email);
    ok(await ca.put('/me/avatar', { image: b64(fakeWebp({ width: 256 })) }));
    await owner.query(`UPDATE lms.tenant_memberships SET status = 'suspended' WHERE id = $1`, [
      a.membershipId,
    ]);
    expect((await cb.get(`/users/${a.userId}/avatar`)).statusCode).toBe(404);
  });
});
