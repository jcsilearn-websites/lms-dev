import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { declarationCount, type RouteDeclaration } from '../src/core/authz';
import { makeApp, type TestApp } from './app';
import { TestClient } from './client';
import { newCourse, newOffering, ok, person, structure } from './courses-helpers';
import {
  type AuthFixture,
  createAuthFixture,
  createPlatformAdmin,
  TEST_PASSWORD,
  testOwnerPool,
} from './support';

// AUTHORIZATION MATRIX. Every endpoint x every kind of caller -> the expected status. This table is
// the specification of who may call what: read it as documentation.
//
// A session belongs to ONE host: a cookie issued by college B is ignored on college A, a tenant
// cookie is ignored on the admin host and a platform-admin cookie is ignored on a tenant host. So
// "institution admin of ANOTHER tenant" and "platform admin on a tenant host" arrive as ANONYMOUS
// (401); on the admin host the tenant users do too. A signed-in user who merely LACKS the permission
// gets 403.
//
// Mutating endpoints are called with an unknown member / tenant id (or an empty body): a caller who
// is allowed gets past authorization and then 404 / 400 / 200 without touching real data, a caller
// who is not is stopped BEFORE body validation (401 / 403, never a validation error).

const U = '00000000-0000-7000-8000-000000000000';

// callers on a tenant host:  anonymous | member | admin | admin of ANOTHER tenant | platform admin
// callers on the admin host: anonymous | tenant member | tenant admin | platform admin
type TenantCallers = [number, number, number, number, number];
type AdminCallers = [number, number, number, number];

interface Row {
  endpoint: string;
  method: string;
  url: string;
  body?: unknown;
  tenantHost: TenantCallers;
  adminHost: AdminCallers;
}

/** Endpoints guarded by a tenant permission (member.*, audit.read): `ok` is what an allowed admin gets. */
const tenantPerm = (method: string, url: string, ok: number, body?: unknown): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  body,
  tenantHost: [401, 403, ok, 401, 401],
  // on the admin host a platform admin has no tenant permission: 403
  adminHost: [401, 401, 401, 403],
});

/** Platform endpoints: only a platform admin on the admin host passes. */
const platformPerm = (method: string, url: string, ok: number, body?: unknown): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  body,
  tenantHost: [401, 403, 403, 401, 401],
  adminHost: [401, 401, 401, ok],
});

/** A tenant permission that EVERY active member has (academic.read, profile.read_own). */
const tenantRead = (method: string, url: string, ok: number, body?: unknown): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  body,
  tenantHost: [401, ok, ok, 401, 401],
  // on the admin host a platform admin has no tenant permission: 403
  adminHost: [401, 401, 401, 403],
});

/** Any signed-in user. */
const authenticated = (method: string, url: string, ok: number, body?: unknown): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  body,
  tenantHost: [401, ok, ok, 401, 401],
  adminHost: [401, 401, 401, ok],
});

/** Public, but only meaningful on a tenant host: the admin host has no college behind it (404). */
const publicTenantOnly = (method: string, url: string): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  // every caller (a foreign or platform cookie is ignored on a tenant host) gets the public answer
  tenantHost: [200, 200, 200, 200, 200],
  adminHost: [404, 404, 404, 404],
});

/**
 * A route declared `scope: 'offering'`: the hook only needs a session, then the service decides in the same
 * statement as the work. With an offering that does not exist every signed-in tenant caller gets `ok` (404, or
 * 400 when the body is invalid: validation runs before the handler); on the admin host a platform admin has no
 * college, so the service answers 403. (`offering-scope.test.ts` covers the same routes against a REAL offering.)
 */
const offeringScoped = (method: string, url: string, ok: number, body?: unknown): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  body,
  tenantHost: [401, ok, ok, 401, 401],
  adminHost: [401, 401, 401, ok === 400 ? 400 : 403],
});

/** Any signed-in user of a college (a platform admin has none: 403). */
const memberOnly = (method: string, url: string, ok: number, body?: unknown): Row => ({
  ...offeringScoped(method, url, ok, body),
});

/** Public storage URLs: the signed token is the credential, so a made-up one is 403 for everybody. */
const signedLink = (method: string, url: string): Row => ({
  endpoint: `${method} ${url}`,
  method,
  url,
  tenantHost: [403, 403, 403, 403, 403],
  adminHost: [403, 403, 403, 403],
});

const ROWS: Row[] = [
  // ---- college branding: public read (sign-in page), institution admin writes
  publicTenantOnly('GET', '/tenant/info'),
  tenantPerm('PATCH', '/tenant/branding', 400, {}),
  // ---- tenant host, institution admin
  tenantPerm('GET', '/members', 200),
  tenantPerm('GET', `/members/${U}`, 404),
  tenantPerm('PATCH', `/members/${U}/role`, 400, {}),
  tenantPerm('POST', `/members/${U}/suspend`, 404),
  tenantPerm('POST', `/members/${U}/reactivate`, 404),
  tenantPerm('DELETE', `/members/${U}`, 404),
  tenantPerm('POST', `/members/${U}/resend-invite`, 404),
  tenantPerm('GET', '/audit', 200),
  tenantPerm('POST', '/auth/invites', 400, {}),
  // unlock: an institution admin on a tenant host, or a platform admin on the admin host
  {
    endpoint: `POST /auth/members/${U}/unlock`,
    method: 'POST',
    url: `/auth/members/${U}/unlock`,
    tenantHost: [401, 403, 404, 401, 401],
    adminHost: [401, 401, 401, 200],
  },
  // ---- academic structure: readable by every member, changed by the institution admin
  ...['academic-years', 'terms', 'departments', 'programs', 'batches', 'sections'].flatMap((e) => [
    tenantRead('GET', `/${e}`, 200),
    tenantRead('GET', `/${e}/${U}`, 404),
    tenantPerm('POST', `/${e}`, 400, {}),
    tenantPerm('PATCH', `/${e}/${U}`, 400, {}),
    tenantPerm('POST', `/${e}/${U}/archive`, 404),
    tenantPerm('POST', `/${e}/${U}/unarchive`, 404),
    tenantPerm('DELETE', `/${e}/${U}`, 404),
  ]),
  tenantPerm('POST', `/academic-years/${U}/set-current`, 404),
  // ---- member profiles: managed by the institution admin, own profile readable by every member
  tenantPerm('GET', `/members/${U}/profile`, 404),
  tenantPerm('PATCH', `/members/${U}/profile`, 400, {}),
  tenantPerm('POST', `/members/${U}/profile/section`, 400, {}),
  tenantPerm('POST', '/sections/move', 400, {}),
  tenantRead('GET', '/me/profile', 404),
  tenantRead('GET', '/me/profile/details', 200),
  tenantRead('PATCH', '/me/profile/details', 400, {}),
  tenantPerm('GET', `/members/${U}/profile/card`, 404),
  // ---- courses and offerings (step 6): the catalog is for administrators
  tenantPerm('GET', '/courses', 200),
  tenantPerm('POST', '/courses', 400, {}),
  tenantPerm('GET', `/courses/${U}`, 404),
  tenantPerm('PATCH', `/courses/${U}`, 400, {}),
  tenantPerm('GET', '/offerings', 200),
  tenantPerm('POST', '/offerings', 400, {}),
  memberOnly('GET', '/me/courses', 200),
  // ---- offering-scoped routes: any member may ask, the offering decides (404 non-participant, 403 lacking)
  offeringScoped('GET', `/offerings/${U}`, 404),
  offeringScoped('PATCH', `/offerings/${U}`, 400, {}),
  offeringScoped('POST', `/offerings/${U}/publish`, 404),
  offeringScoped('POST', `/offerings/${U}/unpublish`, 404),
  offeringScoped('POST', `/offerings/${U}/archive`, 404),
  offeringScoped('GET', `/offerings/${U}/sections`, 404),
  offeringScoped('POST', `/offerings/${U}/sections`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/sections/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/participants`, 404),
  offeringScoped('POST', `/offerings/${U}/participants`, 400, {}),
  offeringScoped('PATCH', `/offerings/${U}/participants/${U}`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/participants/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/participants/${U}/profile`, 404),
  offeringScoped('GET', `/offerings/${U}/outline`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/page`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/download`, 404),
  offeringScoped('POST', `/offerings/${U}/modules`, 400, {}),
  offeringScoped('PATCH', `/offerings/${U}/modules/${U}`, 404, { title: 'x' }),
  offeringScoped('POST', `/offerings/${U}/modules/${U}/move`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/modules/${U}`, 404),
  offeringScoped('POST', `/offerings/${U}/modules/${U}/items`, 400, {}),
  offeringScoped('PATCH', `/offerings/${U}/items/${U}`, 404, { title: 'x' }),
  offeringScoped('POST', `/offerings/${U}/items/${U}/move`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/items/${U}`, 404),
  offeringScoped('POST', `/offerings/${U}/copy`, 400, {}),
  offeringScoped('GET', `/offerings/${U}/copy-preview`, 400),
  offeringScoped('POST', `/offerings/${U}/files`, 400, {}),
  memberOnly('POST', `/files/${U}/confirm`, 404),
  // ---- video lessons (step 7): the same offering-scoped rules
  offeringScoped('POST', `/offerings/${U}/videos`, 400, {}),
  offeringScoped('GET', `/offerings/${U}/videos/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/videos/${U}/upload`, 404),
  offeringScoped('PATCH', `/offerings/${U}/videos/${U}/upload`, 404),
  offeringScoped('POST', `/offerings/${U}/videos/${U}/complete`, 404),
  offeringScoped('DELETE', `/offerings/${U}/videos/${U}`, 404),
  offeringScoped('POST', `/offerings/${U}/videos/${U}/captions`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/videos/${U}/captions/${U}`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/playback`, 404),
  // ---- learning progress (step 8): learners record, instructors / assistants / administrators read the class
  offeringScoped('POST', `/offerings/${U}/items/${U}/progress/heartbeat`, 404, {
    videoId: U,
    streamId: U,
    seq: 1,
    ranges: [],
    position: 0,
    rate: 1,
  }),
  offeringScoped('POST', `/offerings/${U}/items/${U}/progress/viewed`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/progress/complete`, 404),
  offeringScoped('DELETE', `/offerings/${U}/items/${U}/progress/complete`, 404),
  offeringScoped('GET', `/offerings/${U}/progress`, 404),
  memberOnly('GET', '/me/progress', 200),
  offeringScoped('GET', `/offerings/${U}/progress/class`, 404),
  offeringScoped('GET', `/offerings/${U}/progress/class.csv`, 404),
  offeringScoped('GET', `/offerings/${U}/progress/learners/${U}`, 404),
  // ---- question bank (step 9): COURSE scoped, same rules as the offering routes
  offeringScoped('GET', `/courses/${U}/questions`, 404),
  offeringScoped('GET', `/courses/${U}/question-tags`, 404),
  offeringScoped('GET', `/courses/${U}/questions/${U}`, 404),
  offeringScoped('GET', `/courses/${U}/questions/${U}/versions`, 404),
  offeringScoped('GET', `/courses/${U}/questions/${U}/files/${U}`, 404),
  offeringScoped('POST', `/courses/${U}/questions`, 400, {}),
  offeringScoped('PUT', `/courses/${U}/questions/${U}`, 400, {}),
  offeringScoped('POST', `/courses/${U}/questions/${U}/archive`, 404),
  offeringScoped('POST', `/courses/${U}/questions/${U}/unarchive`, 404),
  offeringScoped('GET', `/courses/${U}/question-bulk-imports/template.csv`, 404),
  offeringScoped('GET', `/courses/${U}/question-bulk-imports/template.xlsx`, 404),
  offeringScoped('POST', `/courses/${U}/question-bulk-imports`, 400),
  offeringScoped('GET', `/courses/${U}/question-bulk-imports/${U}`, 404),
  offeringScoped('GET', `/courses/${U}/question-bulk-imports/${U}/errors`, 404),
  offeringScoped('GET', `/courses/${U}/question-bulk-imports/${U}/errors.csv`, 404),
  offeringScoped('POST', `/courses/${U}/question-bulk-imports/${U}/confirm`, 404),
  offeringScoped('POST', `/courses/${U}/question-bulk-imports/${U}/cancel`, 404),
  offeringScoped('GET', `/courses/${U}/question-imports/template.csv`, 404),
  offeringScoped('POST', `/courses/${U}/question-imports`, 400),
  offeringScoped('GET', `/courses/${U}/question-imports/${U}`, 404),
  offeringScoped('GET', `/courses/${U}/question-imports/${U}/rows`, 404),
  offeringScoped('POST', `/courses/${U}/question-imports/${U}/confirm`, 404, {}),
  offeringScoped('POST', `/courses/${U}/question-imports/${U}/cancel`, 404),
  offeringScoped('POST', `/courses/${U}/files`, 400, {}),
  // ---- assessments (step 9): offering scoped. The builder / grading / release routes need participation; a learner
  // only sees the routes of taking an attempt (the database function decides, 404 for a non-participant)
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment`, 404),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assessment`, 404, { attemptsAllowed: 1 }),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assessment/slots`, 404, { slots: [] }),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/preview`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/accommodations`, 404),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assessment/accommodations/${U}`, 404, {
    extraMinutes: 0,
  }),
  offeringScoped('DELETE', `/offerings/${U}/items/${U}/assessment/accommodations/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/me`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/attempts`, 404),
  offeringScoped('GET', `/offerings/${U}/attempts/${U}`, 404),
  offeringScoped('PUT', `/offerings/${U}/attempts/${U}/answers`, 404, { answers: [] }),
  offeringScoped('POST', `/offerings/${U}/attempts/${U}/submit`, 404),
  offeringScoped('GET', `/offerings/${U}/attempts/${U}/result`, 404),
  offeringScoped('GET', `/offerings/${U}/attempts/${U}/files/${U}`, 404),
  // the position is a number: a made-up id fails validation for every caller (the real route is probed in offering-scope)
  offeringScoped('POST', `/offerings/${U}/attempts/${U}/questions/${U}/plays`, 400),
  offeringScoped('POST', `/offerings/${U}/attempts/${U}/recordings`, 404, {
    position: 1,
    requestKey: U,
    contentType: 'audio/webm',
    size: 10,
  }),
  offeringScoped('POST', `/offerings/${U}/attempts/${U}/recordings/${U}/confirm`, 404),
  offeringScoped('GET', `/offerings/${U}/recordings/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/attempts`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/grading/summary`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/grading/answers`, 400),
  offeringScoped('GET', `/offerings/${U}/attempts/${U}/grading`, 404),
  // the position is a number: a made-up id fails validation for every caller (the real route is probed in offering-scope)
  offeringScoped('PUT', `/offerings/${U}/attempts/${U}/questions/${U}/grade`, 400, { score: 0 }),
  offeringScoped('PUT', `/offerings/${U}/attempts/${U}/feedback`, 404, { feedback: null }),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assessment/regrade`, 404, {
    questionId: U,
    action: 'drop',
    dryRun: true,
  }),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/regrades`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assessment/release`, 404, {}),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assessment/analysis`, 404),
  // ---- rubrics (step 10): course scoped like the question bank
  offeringScoped('GET', `/courses/${U}/rubrics`, 404),
  offeringScoped('GET', `/courses/${U}/rubrics/${U}`, 404),
  offeringScoped('POST', `/courses/${U}/rubrics`, 400, {}),
  offeringScoped('PUT', `/courses/${U}/rubrics/${U}`, 400, {}),
  offeringScoped('PATCH', `/courses/${U}/rubrics/${U}`, 404, { archived: true }),
  // ---- training programs, batches, skills (step 15): institution admins; unlock rules are offering scoped
  tenantPerm('POST', '/training-programs', 400, {}),
  tenantPerm('GET', '/training-programs', 200),
  tenantPerm('GET', `/training-programs/${U}`, 404),
  tenantPerm('PATCH', `/training-programs/${U}`, 400, {}),
  tenantPerm('PUT', `/training-programs/${U}/skills`, 400, {}),
  tenantPerm('POST', `/training-programs/${U}/stages`, 400, {}),
  tenantPerm('POST', `/training-programs/${U}/stages/reorder`, 400, {}),
  tenantPerm('PATCH', `/training-programs/${U}/stages/${U}`, 400, {}),
  tenantPerm('DELETE', `/training-programs/${U}/stages/${U}`, 404),
  tenantPerm('PUT', `/training-programs/${U}/stages/${U}/offerings`, 400, {}),
  tenantPerm('POST', `/training-programs/${U}/batches`, 400, {}),
  tenantPerm('GET', `/training-programs/${U}/batches`, 404),
  tenantPerm('GET', `/training-batches/${U}`, 404),
  tenantPerm('PATCH', `/training-batches/${U}`, 400, {}),
  tenantPerm('POST', `/training-batches/${U}/learners`, 400, {}),
  tenantPerm('GET', `/training-batches/${U}/learners`, 404),
  tenantPerm('DELETE', `/training-batches/${U}/learners/${U}`, 404),
  tenantPerm('POST', `/training-batches/${U}/trainers`, 400, {}),
  tenantPerm('DELETE', `/training-batches/${U}/trainers/${U}`, 404),
  tenantPerm('GET', '/skills', 200),
  tenantPerm('POST', '/skills', 400, {}),
  tenantPerm('POST', '/skills/defaults', 200),
  tenantPerm('PATCH', `/skills/${U}`, 400, {}),
  tenantPerm('GET', `/training-programs/${U}/learners/${U}/skills`, 404),
  tenantPerm('POST', `/training-programs/${U}/learners/${U}/evaluate`, 404),
  tenantPerm('GET', `/training-programs/${U}/learners/${U}/evaluation`, 404),
  tenantPerm('GET', `/training-programs/${U}/learners/${U}/evaluations`, 404),
  tenantPerm('POST', `/training-batches/${U}/evaluate`, 404),
  tenantPerm('GET', `/training-batches/${U}/monitor`, 404),
  tenantPerm('GET', `/training-batches/${U}/trainers`, 404),
  tenantPerm('GET', '/recordings/status', 200),
  tenantPerm('GET', `/training-batches/${U}/summary`, 404),
  tenantPerm('POST', `/training-programs/${U}/learners/${U}/interventions`, 400, {}),
  tenantPerm('GET', `/training-programs/${U}/learners/${U}/interventions`, 404),
  tenantPerm('POST', `/training-programs/${U}/learners/${U}/certificate`, 400, {}),
  tenantPerm('GET', '/certificates', 200),
  tenantPerm('GET', `/certificates/${U}`, 404),
  tenantPerm('POST', `/certificates/${U}/revoke`, 400, {}),
  tenantPerm('POST', `/certificates/${U}/pdf`, 404),
  tenantPerm('GET', `/certificates/${U}/download`, 404),
  memberOnly('GET', '/me/certificates', 200),
  memberOnly('GET', `/me/certificates/${U}/download`, 404),
  platformPerm('GET', '/platform/certificates/pending', 200),
  platformPerm('POST', `/platform/certificates/${U}/approve`, 404),
  // public verification: the number is the only key; a made-up one is a 200 "not found" answer for everybody on every host
  {
    endpoint: `GET /certificates/verify/${U}`,
    method: 'GET',
    url: `/certificates/verify/${U}`,
    tenantHost: [200, 200, 200, 200, 200],
    adminHost: [200, 200, 200, 200],
  },
  tenantPerm('GET', `/training-batches/${U}/skills`, 404),
  tenantPerm('GET', `/training-batches/${U}/weak-skills`, 404),
  tenantPerm('GET', '/skill-tags', 400),
  tenantPerm('PUT', '/skill-tags', 400, {}),
  // ---- XP, boards, placement tests, recommendations, program analytics (step 15 C): own data needs only a session of a college
  memberOnly('GET', '/me/programs', 200),
  memberOnly('GET', '/me/teaching-options', 200),
  memberOnly('GET', '/me/grading-queue', 200),
  memberOnly('GET', `/me/programs/${U}`, 404),
  memberOnly('GET', `/me/programs/${U}/skills`, 404),
  memberOnly('GET', '/me/rewards', 200),
  memberOnly('GET', '/me/rewards/ledger', 200),
  tenantPerm('GET', '/badges', 200),
  tenantPerm('POST', '/badges', 400, {}),
  tenantPerm('PATCH', `/badges/${U}`, 400, {}),
  tenantPerm('GET', '/rewards/settings', 200),
  tenantPerm('PATCH', '/rewards/settings', 400, {}),
  memberOnly('GET', '/me/leaderboards', 200),
  memberOnly('GET', `/leaderboards/batch/${U}`, 404),
  memberOnly('GET', `/leaderboards/${U}/${U}`, 400), // not a board kind: refused after the session check
  memberOnly('GET', '/me/leaderboard-preference', 200),
  memberOnly('PUT', '/me/leaderboard-preference', 400, {}),
  // ---- AI Skills Lab (step 16): `ailab.use` is every member's, `ailab.manage` the institution admin's; a college that has not switched the lab
  // on answers 403 `ailab_disabled` to every route but the status and the settings (the real behaviour is in ailab.test.ts)
  tenantRead('GET', '/ailab/status', 200),
  tenantPerm('GET', '/ailab/settings', 200),
  tenantPerm('PATCH', '/ailab/settings', 400, {}),
  tenantRead('GET', '/ailab/rag/corpora', 403),
  tenantRead('GET', `/ailab/rag/corpora/${U}`, 403),
  tenantRead('POST', `/ailab/rag/corpora/${U}/evaluate`, 400, {}),
  tenantRead('POST', `/ailab/rag/corpora/${U}/ask`, 400, {}),
  tenantRead('GET', `/ailab/rag/corpora/${U}/leaderboard`, 403),
  tenantRead('POST', '/ailab/llm/sample', 400, {}),
  tenantPerm('GET', '/ailab/manage/corpora', 403),
  tenantPerm('GET', `/ailab/manage/corpora/${U}`, 403),
  tenantPerm('POST', '/ailab/manage/corpora', 400, {}),
  tenantPerm('PATCH', `/ailab/manage/corpora/${U}`, 400, {}),
  tenantPerm('POST', `/ailab/manage/corpora/${U}/documents`, 400, {}),
  tenantPerm('POST', `/ailab/manage/corpora/${U}/documents/upload`, 400),
  tenantPerm('PATCH', `/ailab/manage/documents/${U}`, 400, {}),
  tenantPerm('DELETE', `/ailab/manage/documents/${U}`, 403),
  tenantPerm('POST', `/ailab/manage/corpora/${U}/gold`, 400, {}),
  tenantPerm('PATCH', `/ailab/manage/gold/${U}`, 400, {}),
  tenantPerm('DELETE', `/ailab/manage/gold/${U}`, 403),
  // ---- Prompt Arena (step 16 part 2)
  tenantRead('GET', '/ailab/prompt/challenges', 403),
  tenantRead('GET', `/ailab/prompt/challenges/${U}`, 403),
  tenantRead('GET', `/ailab/prompt/challenges/${U}/leaderboard`, 403),
  tenantRead('POST', `/ailab/prompt/challenges/${U}/runs`, 400, {}),
  tenantRead('GET', `/ailab/prompt/challenges/${U}/runs`, 403),
  tenantRead('GET', `/ailab/prompt/runs/${U}`, 403),
  tenantPerm('GET', '/ailab/manage/prompt/challenges', 403),
  tenantPerm('POST', '/ailab/manage/prompt/challenges', 400, {}),
  tenantPerm('GET', `/ailab/manage/prompt/challenges/${U}`, 403),
  tenantPerm('PATCH', `/ailab/manage/prompt/challenges/${U}`, 400, {}),
  tenantPerm('DELETE', `/ailab/manage/prompt/challenges/${U}`, 403),
  tenantPerm('POST', `/ailab/manage/prompt/challenges/${U}/cases`, 400, {}),
  tenantPerm('PATCH', `/ailab/manage/prompt/cases/${U}`, 400, {}),
  tenantPerm('DELETE', `/ailab/manage/prompt/cases/${U}`, 403),
  tenantPerm('POST', `/ailab/manage/prompt/challenges/${U}/try`, 400, {}),
  tenantPerm('POST', `/ailab/manage/prompt/challenges/${U}/duplicate`, 403),
  // ---- data challenges and the project inspector (step 16 part 3)
  tenantRead('GET', '/ailab/data/challenges', 403),
  tenantRead('GET', `/ailab/data/challenges/${U}`, 403),
  tenantRead('GET', `/ailab/data/challenges/${U}/files.zip`, 403),
  tenantRead('GET', `/ailab/data/challenges/${U}/files/${U}`, 403),
  tenantRead('POST', `/ailab/data/challenges/${U}/attempts`, 400, {}),
  tenantRead('GET', `/ailab/data/challenges/${U}/attempts`, 403),
  tenantRead('GET', `/ailab/data/challenges/${U}/leaderboard`, 403),
  tenantRead('POST', '/ailab/data/project-check', 400),
  tenantRead('GET', '/ailab/data/project-checks', 403),
  tenantPerm('GET', '/ailab/manage/data/challenges', 403),
  tenantPerm('POST', '/ailab/manage/data/challenges', 400, {}),
  tenantPerm('PATCH', `/ailab/manage/data/challenges/${U}`, 400, {}),
  tenantPerm('GET', `/ailab/manage/data/challenges/${U}/members/${U}/answer-key`, 403),
  // ---- the Security Lab (step 16 part 4)
  tenantRead('GET', '/ailab/security/rules', 403),
  tenantRead('POST', '/ailab/security/rules', 400, {}),
  tenantRead('GET', '/ailab/security/challenges', 403),
  tenantRead('GET', `/ailab/security/challenges/${U}`, 403),
  tenantRead('GET', `/ailab/security/challenges/${U}/files.zip`, 403),
  tenantRead('GET', `/ailab/security/challenges/${U}/files/${U}`, 403),
  tenantRead('POST', `/ailab/security/challenges/${U}/attempts`, 400, {}),
  tenantRead('GET', `/ailab/security/challenges/${U}/attempts`, 403),
  tenantRead('POST', `/ailab/security/challenges/${U}/flags/${U}`, 400, {}),
  tenantRead('GET', `/ailab/security/challenges/${U}/leaderboard`, 403),
  tenantPerm('GET', '/ailab/manage/security/challenges', 403),
  tenantPerm('POST', '/ailab/manage/security/challenges', 400, {}),
  tenantRead('GET', '/ailab/progress', 403),
  tenantPerm('GET', '/ailab/manage/summary', 403),
  tenantRead('GET', '/curriculum/path', 200),
  tenantPerm('GET', '/curriculum/manage', 200),
  tenantPerm('PATCH', `/ailab/manage/security/challenges/${U}`, 400, {}),
  tenantPerm('GET', `/ailab/manage/security/challenges/${U}/members/${U}/answer-key`, 403),
  tenantPerm('PUT', `/training-programs/${U}/placement`, 400, {}),
  memberOnly('GET', `/me/programs/${U}/recommendations`, 404),
  tenantPerm('GET', '/recommendations/settings', 200),
  tenantPerm('PATCH', '/recommendations/settings', 400, {}),
  tenantPerm('GET', `/training-programs/${U}/analytics`, 404),
  tenantPerm('DELETE', `/training-programs/${U}`, 404),
  memberOnly('GET', `/training-batches/${U}/analytics`, 404),
  offeringScoped('GET', `/offerings/${U}/unlock-rules`, 404),
  offeringScoped('POST', `/offerings/${U}/unlock-rules`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/unlock-rules/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/unlock-overrides`, 404),
  offeringScoped('POST', `/offerings/${U}/unlock-overrides`, 400, {}),
  offeringScoped('DELETE', `/offerings/${U}/unlock-overrides/${U}`, 404),
  // ---- assignments (step 10): offering scoped; the learner calls are decided by the database functions
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment`, 404),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assignment`, 404, { maxPoints: 5 }),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assignment/attachments`, 404, { fileIds: [] }),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assignment/rubric`, 404, { rubricId: null }),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/extensions`, 404),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assignment/extensions/${U}`, 404, {
    extendedDueAt: '2030-01-01T00:00:00.000Z',
  }),
  offeringScoped('DELETE', `/offerings/${U}/items/${U}/assignment/extensions/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/me`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assignment/files`, 404, {
    name: 'a.pdf',
    size: 10,
  }),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assignment/files/${U}/confirm`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assignment/submissions`, 404, {
    requestKey: U,
    fileIds: [],
  }),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/files/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/grading/queue`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/grading/summary`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/grading/learners/${U}`, 404),
  offeringScoped('PUT', `/offerings/${U}/items/${U}/assignment/grading/learners/${U}/grade`, 404, {
    submissionId: U,
    rawScore: 1,
  }),
  offeringScoped(
    'PUT',
    `/offerings/${U}/items/${U}/assignment/grading/learners/${U}/penalty-waiver`,
    404,
    { reason: 'because' },
  ),
  offeringScoped(
    'DELETE',
    `/offerings/${U}/items/${U}/assignment/grading/learners/${U}/penalty-waiver`,
    404,
  ),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/grading/files/${U}`, 404),
  offeringScoped('GET', `/offerings/${U}/items/${U}/assignment/submissions.zip`, 404),
  offeringScoped('POST', `/offerings/${U}/items/${U}/assignment/release`, 404, {}),
  // ---- gradebook (step 11): offering scoped (the access check is in the same statement as the work); the queue, the
  // college setting and the grade scales are account level
  offeringScoped('GET', `/offerings/${U}/gradebook`, 404),
  offeringScoped('GET', `/offerings/${U}/gradebook/review`, 404),
  offeringScoped('PATCH', `/offerings/${U}/gradebook/settings`, 404, { outOf: 10 }),
  offeringScoped('PUT', `/offerings/${U}/gradebook/categories`, 404, {
    categories: [{ name: 'x', weight: 1, dropLowest: 0, missingPolicy: 'exclude' }],
  }),
  offeringScoped('PUT', `/offerings/${U}/gradebook/items`, 404, { items: [] }),
  offeringScoped('GET', `/offerings/${U}/gradebook/grid`, 404),
  offeringScoped('GET', `/offerings/${U}/gradebook/learners/${U}`, 404),
  offeringScoped('PUT', `/offerings/${U}/gradebook/marks`, 404, {
    cells: [{ itemId: U, participantId: U, points: '1' }],
  }),
  offeringScoped('POST', `/offerings/${U}/gradebook/mark-imports`, 404, {
    csv: 'register_number,A\nR1,1',
  }),
  offeringScoped('GET', `/offerings/${U}/gradebook/mark-imports/${U}`, 404),
  offeringScoped('POST', `/offerings/${U}/gradebook/mark-imports/${U}/apply`, 404, {}),
  offeringScoped('PUT', `/offerings/${U}/gradebook/learners/${U}/override`, 404, {
    itemId: null,
    points: '1',
    reason: 'because',
  }),
  offeringScoped('DELETE', `/offerings/${U}/gradebook/learners/${U}/override`, 404),
  offeringScoped('POST', `/offerings/${U}/gradebook/submit`, 404),
  offeringScoped('POST', `/offerings/${U}/gradebook/approve`, 404, {}),
  offeringScoped('POST', `/offerings/${U}/gradebook/return`, 404, { comment: 'because' }),
  offeringScoped('POST', `/offerings/${U}/gradebook/unlock`, 404, { reason: 'because' }),
  offeringScoped('GET', `/offerings/${U}/gradebook/export.csv`, 404),
  offeringScoped('GET', `/offerings/${U}/gradebook/export.xlsx`, 404),
  offeringScoped('GET', `/offerings/${U}/me/grades`, 404),
  tenantPerm('GET', '/gradebook/queue', 200),
  tenantPerm('GET', '/gradebook/settings', 200),
  tenantPerm('PATCH', '/gradebook/settings', 200, { allowSelfApproval: false }),
  tenantRead('GET', '/grade-scales', 200),
  tenantPerm('POST', '/grade-scales', 400, {}),
  tenantPerm('PUT', `/grade-scales/${U}`, 400, {}),
  tenantPerm('PATCH', `/grade-scales/${U}`, 404, { archived: true }),
  // ---- dashboards, reports, at-risk and usage (step 12)
  memberOnly('GET', '/me/dashboard', 200),
  memberOnly('GET', '/me/teaching/dashboard', 200),
  offeringScoped('GET', `/offerings/${U}/dashboard`, 404),
  offeringScoped('GET', `/offerings/${U}/videos/${U}/engagement`, 404),
  offeringScoped('GET', `/offerings/${U}/at-risk`, 404),
  offeringScoped('GET', `/offerings/${U}/at-risk.csv`, 404),
  offeringScoped('GET', `/offerings/${U}/at-risk.xlsx`, 404),
  tenantPerm('GET', '/analytics/settings', 200),
  tenantPerm('PATCH', '/analytics/settings', 200, {}),
  tenantPerm('GET', '/reports/active-users', 200),
  // course health ("Needs attention"): institution admins only, behind a college setting; the route key above covers the pattern
  tenantPerm('GET', `/reports/${U}`, 400),
  tenantPerm('GET', `/reports/${U}/export`, 400),
  platformPerm('GET', '/platform/usage', 200),
  platformPerm('GET', '/platform/usage/export', 400),
  // ---- notifications and email (step 13)
  memberOnly('GET', '/notifications', 200),
  // the bell: members of a college, and a platform admin on the admin host (their own inbox)
  authenticated('GET', '/notifications/unread-count', 200),
  // profile photos (step 19): every signed-in person, on a college host and on the admin host
  authenticated('GET', '/me/avatar', 200),
  authenticated('PUT', '/me/avatar', 400, {}),
  authenticated('DELETE', '/me/avatar', 200),
  authenticated('GET', `/users/${U}/avatar`, 404),
  memberOnly('POST', '/notifications/read-all', 200),
  memberOnly('POST', `/notifications/${U}/read`, 200),
  memberOnly('GET', '/me/notification-preferences', 200),
  memberOnly('PUT', '/me/notification-preferences', 400, {}),
  // ---- data protection (step 14b): the caller's own data export (members of a college only)
  memberOnly('POST', '/me/data-exports', 400, {}),
  memberOnly('GET', '/me/data-exports', 200),
  memberOnly('GET', `/me/data-exports/${U}/download`, 404),
  // erasure inside a college: the member's own routes, then the administrators' (permission privacy.erasure.approve)
  memberOnly('GET', '/me/erasure/preview', 200),
  memberOnly('GET', '/me/erasure', 200),
  memberOnly('POST', '/me/erasure', 400, {}),
  memberOnly('POST', '/me/erasure/cancel', 404),
  // erasure of the whole account: the member of exactly one college (combined), then the platform administrators' path
  memberOnly('GET', '/me/account-erasure', 200),
  memberOnly('POST', '/me/account-erasure', 400, {}),
  platformPerm('GET', '/platform/account-erasures', 200),
  platformPerm('POST', '/platform/account-erasures', 400, {}),
  platformPerm('POST', `/platform/account-erasures/${U}/approve`, 404),
  platformPerm('POST', `/platform/account-erasures/${U}/reject`, 404),
  platformPerm('POST', `/platform/account-erasures/${U}/cancel`, 404),
  tenantPerm('GET', '/privacy/erasure-requests', 200),
  tenantPerm('POST', `/privacy/erasure-requests/${U}/approve`, 404),
  tenantPerm('POST', `/privacy/erasure-requests/${U}/reject`, 404),
  tenantPerm('POST', `/privacy/erasure-requests/${U}/cancel`, 404),
  tenantPerm('GET', '/notifications/settings', 200),
  tenantPerm('PATCH', '/notifications/settings', 200, {}),
  authenticated('GET', '/me/email-status', 200),
  tenantPerm('GET', '/email/suppressions', 200),
  tenantPerm('DELETE', `/email/suppressions/${U}`, 404),
  platformPerm('GET', '/platform/email/suppressions', 200),
  platformPerm('DELETE', `/platform/email/suppressions/${U}`, 404),
  platformPerm('PUT', `/platform/tenants/${U}/email-sender`, 404, { fromAddress: null }),
  platformPerm('GET', '/platform/notifications', 200),
  platformPerm('POST', '/platform/notifications/read', 200, {}),
  // unsubscribe: public, the signed token is the credential; a made-up one is 400 for everybody on every host
  {
    endpoint: 'GET /notifications/unsubscribe',
    method: 'GET',
    url: `/notifications/unsubscribe?t=${'x'.repeat(24)}`,
    tenantHost: [400, 400, 400, 400, 400],
    adminHost: [400, 400, 400, 400],
  },
  {
    endpoint: 'POST /notifications/unsubscribe',
    method: 'POST',
    url: '/notifications/unsubscribe',
    body: { token: 'x'.repeat(24) },
    tenantHost: [400, 400, 400, 400, 400],
    adminHost: [400, 400, 400, 400],
  },
  {
    endpoint: 'POST /notifications/unsubscribe/one-click',
    method: 'POST',
    url: `/notifications/unsubscribe/one-click?t=${'x'.repeat(24)}`,
    tenantHost: [400, 400, 400, 400, 400],
    adminHost: [400, 400, 400, 400],
  },
  // the provider webhook: public, the signature is the credential; without a configured key it answers 503
  {
    endpoint: `POST /email/webhooks/${U}`,
    method: 'POST',
    url: '/email/webhooks/sendgrid',
    body: [],
    tenantHost: [503, 503, 503, 503, 503],
    adminHost: [503, 503, 503, 503],
  },
  // the local video provider's playback files: the token in the path is the credential, the session says who
  // asks; a made-up token is 403 for every signed-in caller (on the admin host a platform admin has no college)
  {
    endpoint: `GET /video/play/${U}/${U}/*`,
    method: 'GET',
    url: `/video/play/${U}/${U}/master.m3u8`,
    tenantHost: [401, 403, 403, 401, 401],
    adminHost: [401, 401, 401, 403],
  },
  // ---- the local storage driver's signed URLs (development driver; the token is the credential)
  signedLink('PUT', `/storage/upload/${U}`),
  signedLink('GET', `/storage/download/${U}`),
  // ---- bulk import: institution admin only (import.run)
  tenantPerm('GET', '/imports/templates/students.csv', 200),
  tenantPerm('GET', '/imports/templates/faculty.csv', 200),
  tenantPerm('POST', '/imports', 400),
  tenantPerm('GET', '/imports', 200),
  tenantPerm('GET', `/imports/${U}`, 404),
  tenantPerm('GET', `/imports/${U}/rows`, 404),
  tenantPerm('GET', `/imports/${U}/errors.csv`, 404),
  tenantPerm('POST', `/imports/${U}/confirm`, 404, {}),
  tenantPerm('POST', `/imports/${U}/cancel`, 404),
  // ---- admin host, platform admin
  platformPerm('POST', '/platform/tenants', 400, {}),
  platformPerm('GET', '/platform/tenants', 200),
  platformPerm('GET', `/platform/tenants/${U}`, 404),
  platformPerm('PATCH', `/platform/tenants/${U}`, 404, { name: 'x' }),
  platformPerm('POST', `/platform/tenants/${U}/suspend`, 404),
  platformPerm('POST', `/platform/tenants/${U}/reactivate`, 404),
  platformPerm('POST', `/platform/tenants/${U}/admin-invite`, 404, {
    email: 'nobody@matrix.test',
    displayName: 'Nobody',
  }),
  platformPerm('GET', `/platform/tenants/${U}/members`, 404),
  platformPerm('GET', '/platform/audit', 200),
  // ---- any signed-in user
  authenticated('GET', '/auth/me', 200),
  authenticated('GET', '/me/mfa', 200),
  // step-up and the person's own factor (step 14c part 2): nobody here is enrolled
  authenticated('POST', '/me/mfa/step-up', 400, {}),
  authenticated('POST', '/me/mfa/replace/start', 409),
  authenticated('POST', '/me/mfa/replace/confirm', 400, {}),
  authenticated('POST', '/me/mfa/recovery-codes', 409),
  authenticated('POST', '/me/mfa/disable', 409),
  // resets of a lost second factor: platform administrators on the admin host
  platformPerm('GET', '/platform/mfa-resets', 200),
  platformPerm('POST', '/platform/mfa-resets', 400, {}),
  platformPerm('POST', `/platform/mfa-resets/${U}/approve`, 404),
  platformPerm('POST', `/platform/mfa-resets/${U}/reject`, 404),
  platformPerm('POST', `/platform/mfa-resets/${U}/cancel`, 404),
  authenticated('GET', '/auth/sessions', 200),
  authenticated('DELETE', `/auth/sessions/${U}`, 404),
];

/** Routes that are intentionally not in the matrix, and why. */
const NOT_IN_MATRIX: Record<string, string> = {
  'POST /auth/logout':
    'authenticated; it would end the shared test sessions (covered in auth.flows)',
  'POST /auth/password/change': 'authenticated; changes the shared test password (auth.flows)',
  'POST /auth/login': 'public',
  'POST /auth/password/forgot': 'public',
  'POST /auth/password/reset': 'public',
  'POST /auth/invites/accept': 'public',
  // two-factor sign-in (step 14c): the challenge cookie or the emailed token is the authority
  'POST /auth/mfa/verify': 'public',
  'POST /auth/mfa/enrol/start': 'public',
  'POST /auth/mfa/enrol/confirm': 'public',
  // common sign-in (docs/adr/0027-common-login.md): public by design, the password / ticket cookie / one-time code is the authority;
  // every case (wrong host, no ticket, replay, other college) is in test/common-login.test.ts
  'POST /auth/common/login': 'public (test/common-login.test.ts)',
  'POST /auth/common/mfa/verify': 'public (test/common-login.test.ts)',
  'GET /auth/common/colleges': 'public, ticket cookie (test/common-login.test.ts)',
  'POST /auth/common/choose': 'public, ticket cookie (test/common-login.test.ts)',
  'POST /auth/handoff/exchange': 'public, one-time code (test/common-login.test.ts)',
  'GET /health/live': 'public',
  'GET /health/ready': 'public',
  'GET /metrics': 'public + bearer token (test/observability.test.ts)',
  'POST /csp-report': 'public, rate limited, writes nothing (test/csp.test.ts)',
  'POST /client-errors':
    'public, rate limited, 4 KB, scrubbed, no database access (test/client-errors.test.ts)',
};

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
const routes: { key: string; url: string; kinds: number }[] = [];

// one client per caller, per host
let tenant: {
  anon: TestClient;
  member: TestClient;
  admin: TestClient;
  otherAdmin: TestClient;
  platform: TestClient;
};
let adminHost: { anon: TestClient; member: TestClient; admin: TestClient; platform: TestClient };

/** A client on `host` that replays the cookies of an already signed-in client (a different host). */
function replay(host: string, from: TestClient): TestClient {
  const c = new TestClient(t, host);
  c.cookies = new Map(from.cookies);
  return c;
}

beforeAll(async () => {
  owner = testOwnerPool();
  t = makeApp();
  t.app.addHook('onRoute', (route) => {
    // Fastify derives a HEAD route from every GET route; it carries the same declaration
    if (route.url.startsWith('/docs') || route.schema?.hide === true || route.method === 'HEAD')
      return;
    routes.push({
      // the matrix lists routes WITHOUT the /api prefix (TestClient adds it); see the prefix test below
      key: `${String(route.method)} ${route.url.replace(/^\/api(?=\/)/, '')}`,
      url: route.url,
      kinds: declarationCount(route.config as RouteDeclaration | undefined),
    });
  });
  A = await createAuthFixture(owner, 'mx-a');
  B = await createAuthFixture(owner, 'mx-b');
  const root = await createPlatformAdmin(owner, 'root@matrix.test');
  await t.app.ready();

  const login = async (host: string, email: string) => {
    const c = new TestClient(t, host);
    expect((await c.login(email, TEST_PASSWORD)).statusCode).toBe(200);
    return c;
  };
  const member = await login(A.host, A.memberEmail);
  const admin = await login(A.host, A.adminEmail);
  const otherAdmin = await login(B.host, B.adminEmail);
  const platform = await login('admin.localhost', root.email);
  tenant = {
    anon: new TestClient(t, A.host),
    member,
    admin,
    otherAdmin: replay(A.host, otherAdmin), // college B's cookie presented to college A
    platform: replay(A.host, platform), // the platform admin's cookie presented to a tenant host
  };
  adminHost = {
    anon: new TestClient(t, 'admin.localhost'),
    member: replay('admin.localhost', member),
    admin: replay('admin.localhost', admin),
    platform,
  };
});

afterAll(async () => {
  await t.close();
  await owner.end();
});

const send = (c: TestClient, row: Row) =>
  c.request(row.method, row.url, row.body === undefined ? {} : { body: row.body });

describe('authorization matrix: tenant host', () => {
  it.each(ROWS)('$endpoint', async (row) => {
    const callers = [
      tenant.anon,
      tenant.member,
      tenant.admin,
      tenant.otherAdmin,
      tenant.platform,
    ] as const;
    const names = [
      'anonymous',
      'member',
      'admin of this tenant',
      'admin of ANOTHER tenant',
      'platform admin on a tenant host',
    ];
    const actual: number[] = [];
    for (const c of callers) actual.push((await send(c, row)).statusCode);
    expect(Object.fromEntries(names.map((n, i) => [n, actual[i]])), row.endpoint).toEqual(
      Object.fromEntries(names.map((n, i) => [n, row.tenantHost[i]])),
    );
  });
});

describe('authorization matrix: admin host', () => {
  it.each(ROWS)('$endpoint', async (row) => {
    const callers = [
      adminHost.anon,
      adminHost.member,
      adminHost.admin,
      adminHost.platform,
    ] as const;
    const names = ['anonymous', 'tenant member', 'tenant admin', 'platform admin'];
    const actual: number[] = [];
    for (const c of callers) actual.push((await send(c, row)).statusCode);
    expect(Object.fromEntries(names.map((n, i) => [n, actual[i]])), row.endpoint).toEqual(
      Object.fromEntries(names.map((n, i) => [n, row.adminHost[i]])),
    );
  });
});

// PARTICIPATION. The rows above use an offering that does not exist, so they only say what an ACCOUNT role may do. For
// `participant.read` the answer depends on the part the caller takes in THAT offering: here it is, for the section list, with
// real offerings. A role in one offering is worth nothing in another: a non-participant gets 404 (existence is not revealed),
// a participant whose part lacks the permission gets 403.
describe('authorization matrix: the section list of a real offering, by participation', () => {
  const answers: Record<string, TestClient> = {};
  /** offering A and a second offering of the SAME course; offering B of another course */
  const offerings = { a: '', a2: '', b: '' };
  const sectionOf = { a: '', a2: '', b: '' };

  beforeAll(async () => {
    const admin = tenant.admin;
    const st = await structure(admin);
    const courseA = await newCourse(admin);
    const courseB = await newCourse(admin);
    const term2 = ok(
      await admin.post('/terms', {
        academicYearId: st.yearId,
        name: 'Second term',
        startDate: '2027-01-01',
        endDate: '2027-03-31',
      }),
    );
    offerings.a = (await newOffering(admin, courseA.id, st.termId)).id;
    offerings.a2 = (await newOffering(admin, courseA.id, term2.id)).id;
    offerings.b = (await newOffering(admin, courseB.id, st.termId)).id;
    sectionOf.a = st.sectionA;
    sectionOf.a2 = st.sectionB;
    sectionOf.b = ok(await admin.post('/sections', { batchId: st.batchId, code: 'C' })).id;
    for (const key of ['a', 'a2', 'b'] as const) {
      ok(await admin.post(`/offerings/${offerings[key]}/sections`, { sectionId: sectionOf[key] }));
    }

    const who = async (name: string, parts: [keyof typeof offerings, string][]) => {
      const p = await person(owner, t, A, name);
      for (const [key, participation] of parts) {
        ok(
          await admin.post(`/offerings/${offerings[key]}/participants`, {
            userId: p.userId,
            participation,
          }),
        );
      }
      answers[name] = p.client;
      return p;
    };
    await who('instructor of A', [['a', 'instructor']]);
    await who('assistant of A', [['a', 'assistant']]);
    await who('learner of A', [['a', 'learner']]);
    await who('instructor of the other offering of course A', [['a2', 'instructor']]);
    await who('instructor of B', [['b', 'instructor']]);
    await who('instructor of A, learner of B', [
      ['a', 'instructor'],
      ['b', 'learner'],
    ]);
    const former = await who('former instructor of A', [['a', 'instructor']]);
    const list = ok(
      await admin.get(`/offerings/${offerings.a}/participants`, { query: 'limit=100' }),
    );
    const row = list.items.find((x: { userId: string }) => x.userId === former.userId);
    ok(await admin.delete(`/offerings/${offerings.a}/participants/${row.id}`));
    await who('member who takes no part', []);
    // learners see published offerings only: published, a learner's refusal is about the permission, not visibility
    for (const [name, key] of [
      ['instructor of A', 'a'],
      ['instructor of the other offering of course A', 'a2'],
      ['instructor of B', 'b'],
    ] as const) {
      ok(await (answers[name] as TestClient).post(`/offerings/${offerings[key]}/publish`));
    }
    answers['institution admin'] = admin;
    answers.anonymous = tenant.anon;
    answers['admin of ANOTHER tenant'] = tenant.otherAdmin;
  });

  //                                                  A    A (2nd)   B
  const EXPECTED: [string, number, number, number][] = [
    ['instructor of A', 200, 404, 404],
    ['assistant of A', 200, 404, 404],
    ['learner of A', 403, 404, 404],
    ['instructor of the other offering of course A', 404, 200, 404],
    ['instructor of B', 404, 404, 200],
    ['instructor of A, learner of B', 200, 404, 403],
    ['former instructor of A', 404, 404, 404],
    ['member who takes no part', 404, 404, 404],
    ['institution admin', 200, 200, 200],
    ['anonymous', 401, 401, 401],
    ['admin of ANOTHER tenant', 401, 401, 401],
  ];

  it.each(EXPECTED)('%s', async (name, a, a2, b) => {
    const expected = { a, a2, b };
    for (const key of ['a', 'a2', 'b'] as const) {
      const res = await (answers[name] as TestClient).get(`/offerings/${offerings[key]}/sections`);
      expect(res.statusCode, `${name} on ${key}`).toBe(expected[key]);
      // an answer holds the sections of the offering asked for, and no refusal names one
      if (res.statusCode === 200) {
        expect(res.json().items.map((x: { sectionId: string }) => x.sectionId)).toEqual([
          sectionOf[key],
        ]);
      } else {
        expect(res.body).not.toContain(sectionOf[key]);
      }
    }
  });
});

describe('the matrix covers the whole API', () => {
  it('every registered route is in the matrix or has a documented reason not to be', () => {
    const normalize = (url: string) => url.replace(/:[A-Za-z]+/g, U);
    const inMatrix = new Set(ROWS.map((r) => r.endpoint));
    const uncovered = routes
      .map((r) => r.key.replace(/^(\w+) (.*)$/, (_m, m, u) => `${m} ${normalize(u)}`))
      .filter(
        (k) => !inMatrix.has(k) && !(k.replace(U, ':x') in NOT_IN_MATRIX) && !(k in NOT_IN_MATRIX),
      );
    expect(uncovered).toEqual([]);
  });

  it('every application route lives under /api; only the health probes are also at the root (and the metrics scrape target lives there alone)', () => {
    const outside = routes.filter(
      (r) => !r.url.startsWith('/api/') && !r.url.startsWith('/health/') && r.url !== '/metrics',
    );
    expect(outside.map((r) => r.key)).toEqual([]);
    // the probes are reachable at both places
    for (const probe of ['/health/live', '/health/ready']) {
      expect(routes.some((r) => r.url === probe)).toBe(true);
      expect(routes.some((r) => r.url === `/api${probe}`)).toBe(true);
    }
  });

  it('every route declares exactly one authorization kind', () => {
    expect(routes.filter((r) => r.kinds !== 1)).toEqual([]);
  });
});
