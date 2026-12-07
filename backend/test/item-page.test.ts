// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import { addAssessment, type Exam, exam } from './assessments-helpers';
import { addAssignment, inHours } from './assignments-helpers';
import type { TestClient } from './client';
import { doc, errorCode, type Json, loginAs, ok, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// GET /offerings/:id/items/:itemId/page: one answer for what the item page paints. Each part must be EXACTLY what its own endpoint
// answers, a part the caller may not have is absent, and nothing crosses a college. Plus the round-trip budgets.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let e: Exam;
let other: Exam;
let admin: TestClient;
let textItem: Json;
let assignmentItem: Json;
let quizItem: Json;
let videoItem: Json;
let lockedItem: Json;

const pagePath = (offeringId: string, itemId: string) =>
  `/offerings/${offeringId}/items/${itemId}/page`;

async function item(x: Exam, kind: string, over: Json = {}): Promise<Json> {
  return ok(
    await x.instructor.client.post(`/offerings/${x.offeringId}/modules/${x.moduleId}/items`, {
      kind,
      title: `a ${kind}`,
      published: true,
      ...over,
    }),
  );
}

/** A "ready" video made by hand: only the SQL is under test here (video.test.ts runs ffmpeg). */
async function readyVideoItem(): Promise<Json> {
  const id = newId();
  await owner.query(
    `INSERT INTO lms.video_assets (id, tenant_id, offering_id, created_by, original_name, declared_size, status,
                                   duration_ms, hls_prefix, ready_at, upload_offset, progress, renditions)
     VALUES ($1, $2, $3, $4, 'v.mp4', 1000, 'ready', 4000, $5, now(), 1000, 100, $6::jsonb)`,
    [
      id,
      A.tenantId,
      e.offeringId,
      e.instructor.userId,
      `${A.tenantId}/${id}/hls`,
      JSON.stringify([{ name: '240p', width: 320, height: 240, videoKbps: 200, bytes: 3000 }]),
    ],
  );
  return item(e, 'video', { videoId: id });
}

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp({ env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'page-a');
  B = await createAuthFixture(owner, 'page-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  e = await exam(owner, t, A, admin, await structure(admin), 1);
  const adminB = await loginAs(t, B.host, B.adminEmail);
  other = await exam(owner, t, B, adminB, await structure(adminB), 1);
  textItem = await item(e, 'text', { body: doc('read me') });
  assignmentItem = await addAssignment(e, { settings: { dueAt: inHours(24) } });
  quizItem = await addAssessment(e, { slots: [] });
  videoItem = await readyVideoItem();
  lockedItem = await item(e, 'text', { body: doc('later'), availableFrom: inHours(48) });
  await admin.get('/auth/me');
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

/** The server's clock differs between two calls: everything else must be identical. */
const stable = (v: unknown) =>
  JSON.parse(JSON.stringify(v, (k, x) => (k === 'serverNow' || k === 'expiresAt' ? 'now' : x)));
const playbackShape = (p: Json) => ({
  ...stable(p),
  // the token in the URL is minted per session
  manifestUrl: p.manifestUrl.replace(/play\/[^/]+/, 'play/T'),
  posterUrl: p.posterUrl?.replace(/play\/[^/]+/, 'play/T') ?? null,
});

describe('the item page in one answer', () => {
  const me = () => e.learners[0]!.client;
  const url = (id: string) => `/offerings/${e.offeringId}/items/${id}`;

  it('a text item: the item and my progress, equal to their own endpoints, and no other part', async () => {
    const page = ok(await me().get(pagePath(e.offeringId, textItem.id)));
    expect(Object.keys(page).sort()).toEqual(['item', 'progress']);
    expect(page.item).toEqual(ok(await me().get(url(textItem.id))));
    expect(page.progress).toEqual(ok(await me().get(`/offerings/${e.offeringId}/progress`)));
  });

  it('an assignment and a quiz carry their view data; staff get none (their own endpoint says why)', async () => {
    const a = ok(await me().get(pagePath(e.offeringId, assignmentItem.id)));
    expect(stable(a.assignment)).toEqual(
      stable(ok(await me().get(`${url(assignmentItem.id)}/assignment/me`))),
    );
    const q = ok(await me().get(pagePath(e.offeringId, quizItem.id)));
    expect(stable(q.assessment)).toEqual(
      stable(ok(await me().get(`${url(quizItem.id)}/assessment/me`))),
    );
    for (const id of [assignmentItem.id, quizItem.id]) {
      const staff = ok(await e.instructor.client.get(pagePath(e.offeringId, id)));
      expect(staff.assignment).toBeUndefined();
      expect(staff.assessment).toBeUndefined();
      expect(staff.progress.participant).toBe(false);
    }
  });

  it('a ready video carries a playback session of the caller', async () => {
    const page = ok(await me().get(pagePath(e.offeringId, videoItem.id)));
    const own = ok(await me().post(`${url(videoItem.id)}/playback`));
    expect(playbackShape(page.playback)).toEqual(playbackShape(own));
  });

  it('a locked item carries no view data', async () => {
    const page = ok(await me().get(pagePath(e.offeringId, lockedItem.id)));
    expect(page.item.locked).toBe(true);
    expect(page.item.body).toBeNull();
    expect(Object.keys(page).sort()).toEqual(['item', 'progress']);
  });

  it('cross-tenant and non-participants: 404, nothing of the other college', async () => {
    // college B's learner on B's host with A's ids, and A's learner with B's ids
    const b = other.learners[0]!.client;
    for (const res of [
      await b.get(pagePath(e.offeringId, videoItem.id)),
      await me().get(pagePath(other.offeringId, videoItem.id)),
      await me().get(pagePath(e.offeringId, newId())),
    ]) {
      expect(res.statusCode, res.body).toBe(404);
      expect(res.json()).not.toHaveProperty('item');
    }
    // an administrator of B sees every offering of B, and none of A's
    const adminB = await loginAs(t, B.host, B.adminEmail);
    const res = await adminB.get(pagePath(e.offeringId, videoItem.id));
    expect(res.statusCode, res.body).toBe(404);
    expect(errorCode(res)).toBe('offering_not_found');
  });

  it('round trips: session + item (3) + progress (3) + the view (assignment / quiz: 1, video: 3)', async () => {
    for (const [name, id, max] of [
      ['text', textItem.id, 7],
      ['assignment', assignmentItem.id, 8],
      ['quiz', quizItem.id, 8],
      ['video', videoItem.id, 10],
    ] as const) {
      t.statements.reset();
      ok(await me().get(pagePath(e.offeringId, id)));
      await t.app.modules.background.drain();
      process.stdout.write(
        `ROUND-TRIPS item page (${name}): ${t.statements.count} (budget ${max})\n`,
      );
      expect(t.statements.count, name).toBeLessThanOrEqual(max);
    }
  });
});
