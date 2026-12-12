# JCS iLearn LMS — engineering guide (read this first)

Production multi-tenant SaaS LMS sold to multiple colleges. This is a commercial product, not a demo.
Steps 1 (foundation), 1b (module-based restructure), 2 (authentication + tenant resolution), 2b (round-trip
budget + cleanup jobs), 4 (permission system + member and tenant management), 5 (academic structure, member
profiles, bulk CSV import, Postgres job queue), 5b (the frontend for all of them) and 6 (courses, offerings,
participation, course content, file storage; backend + frontend), 6b (soft removal, PostgreSQL 17 everywhere), 7 (video
lessons behind provider interfaces; backend + frontend), 8 (learning progress tracking; backend + frontend), 9 (quizzes and
exams: question bank, assessments, attempt engine, grading; backend + frontend) and 10 (assignments: submissions, rubrics, grading,
blind grading, late penalties, bulk ZIP, and the offering copy of assessments and assignments; backend + frontend) and 11 (the gradebook:
categories, exact calculation, approval and immutable snapshots, exports; backend + frontend) and 12 (dashboards, rollups, at-risk learners,
usage metering; backend + frontend) and 13 (notifications and real email: outbox, SMTP + SendGrid, bounce webhooks, suppression, unsubscribe,
in-app bell, preferences, reminders and digests; backend + frontend) and 14a (production hardening: shared rate limiting, signing-key rotation, strict CSP,
cross-tenant fuzz, observability, resilience; backend + E2E) and 15 part A (training programs, skills, unlock rules, certificates, batch monitor, program installer; backend only: see "Training programs, skills and certificates") are built; **14b is built part by part: data protection (14b-1, parts 1-4) backups with the restore drill (14b-2 part B), the load-test harness (part C), the service worker + error boundary (part D) and the production-config doc (part E) are built; 14b is complete:
read `docs/step-14b-notes.md`**. Do not build features beyond the current step without being asked.

## Architecture (decided — do not change without asking the owner)

- **Modular monolith**, two pnpm workspace packages: `backend/` (API + worker + DB code, one codebase) and
  `frontend/` (React SPA). No Turborepo. See `docs/adr/`.
- Backend: Node 24 LTS + Fastify 5. Frontend: React + Vite + TanStack Query + TanStack Router + Tailwind (ADR 0012).
- Database: PostgreSQL, **shared schema**, every tenant-owned table has `tenant_id`, enforced by
  **Row-Level Security** (enabled AND forced). **PostgreSQL 17 everywhere** (local, CI, Cloud SQL; ADR 0014): the code refuses any other major.
- ORM: Drizzle (typed queries). **Migrations are hand-written SQL files** (`backend/migrations`); each module's
  `<module>.model.ts` mirrors its tables and `backend/test/schema-drift.test.ts` fails on drift.
- Validation: TypeBox schemas on **every route, request AND response** (fast-json-stringify + OpenAPI).
- IDs: UUIDv7 generated in the app (`newId()` in `core/uuid.ts`), not by the DB. Rows created INSIDE a statement (sync, copy,
  queued jobs, set-based audit rows) use `lms.uuid_v7()` (migration 0020, portable plpgsql RFC 9562; never native `uuidv7()` /
  `gen_random_uuid()` for ids). Timestamps: `timestamptz`, UTC.
- Deploy target later: Google Cloud Run + Cloud SQL (asia-south1). Stateless, 12-factor, config only
  from env vars, graceful shutdown on SIGTERM.
- Dev and test DB: **PostgreSQL 17 installed natively on the developer machine (localhost:5432)**, no Docker (ADR 0011;
  Supabase is no longer used, ADR 0006 is superseded). Dev = database `lms_dev`; tests = one database per Vitest worker
  `lms_test_1 ... _N` derived from the `TEST_DATABASE_URL` base name (`lms_test`). The cluster needs the roles `anon` and
  `authenticated` (CI creates them too, so migrations behave the same everywhere): `pnpm db:local:setup`.
  Standard `pg` driver, our own roles and policies only (no third-party auth / storage / realtime / data API).

## Repo layout

```
/  package.json  pnpm-workspace.yaml  biome.json  tsconfig.base.json  .dependency-cruiser.cjs
   CLAUDE.md  README.md  .env.example  .github/  docs/
backend/
  src/
    server.ts       API entrypoint (start, warm DB pool, graceful shutdown)
    worker.ts       worker entrypoint (startWorker + main; runs handlers from the modules)
    app.ts          builds the Fastify app: wires plugins + every module's routes
    core/authz/     permission catalog, role maps, can(), route-declaration hook, generated-docs renderer
    composition.ts  composition root: plain factories wiring repos -> services -> controllers/handlers
    config/         env validation, SSL options, logger config, secret redaction
    db/             pools/client, withTenant, migration runner, seed, lms schema namespace
    core/           AppError classes + central error handler, request-id, security plugins,
                    OpenAPI, pagination helpers, uuid, tenant log binding, job-handler types
    contracts/      shared TypeBox schemas + types exported to the frontend (leaf folder)
    core/storage/   StorageProvider (local signed-URL driver, gcs driver), file types + magic bytes
    core/zip.ts     streaming store-only ZIP writer (ZIP64, data descriptors); core/filenames.ts safeFileName (zip-slip, device names)
    core/mail/      EmailProvider (smtp, sendgrid, console, file), BounceWebhookAdapter, templates, unsubscribe tokens, send-rate limiter, guard (deadline + circuit breaker)
    core/keyring.ts signing-key ring (key ids, rotation, legacy tokens)   core/rate-limit/ store interface, local (batched) and strict tiers, Redis stub
    core/telemetry.ts OpenTelemetry (spans, metrics; no-op when not installed)   core/resilience.ts withTimeout + circuit breaker   core/health-server.ts the worker's port
    core/video/     VideoProvider (local = ffmpeg + HLS served by the API; gcp / bunny stubs), playback tokens, ffmpeg/ffprobe runner
    modules/<module>/   health, tenants (+tenant_settings), users, memberships, audit, sessions, auth,
                        jobs (queue), academics, profiles, imports, courses, content, files, video, progress,
                        questions (bank, versions, CSV import), assessments (settings, attempts, grading, regrade),
                        rubrics (per course, versioned), recordings (spoken answers), assignments (settings, submissions, grading, blind keys, ZIP, extensions),
                        gradebook (categories, items, exact calculation, marks, CSV import, overrides, approval, snapshots, export, grade scales),
                        analytics (activity, rollups, dashboards, at-risk, reports + exports), usage (monthly metering, platform usage),
                        email (outbox delivery, suppressions, provider webhooks), notifications (in-app, preferences, settings, unsubscribe, reminder / digest scan),
                        ratelimit (the shared PostgreSQL limiter store + purge), ops (GET /metrics, POST /csp-report, the operations gauges)
  migrations/       numbered SQL files
loadtest/            load-test harness (plain Node + undici): seed, six scenarios, runner, guard, stats / schedule helpers, smoke + local-run scripts, node --test unit tests
scripts/backup/     db:backup, db:restore, db:verify-restore, db:verify-roles (plain Node .mjs: lib, roles specification); scripts/audit.mjs
  test/             global setup, DB reset, guards, shared helpers, cross-cutting DB tests
  bench/            autocannon benchmark
frontend/src/
  app/              app shell, root layout (branding, 404 college), providers, router (one route tree per host kind), theme
  features/<feature>/  auth, tenant, dashboard, members, academics, imports, audit, settings, me, platform, courses, video, progress,
                       assessments (bank/, builder/, grading/, exam/ + results), assignments (learner page, builder, grading, rubrics),
                       gradebook (grid, settings, explanation, approval, learner grades, grade scales),
                       analytics (charts/ hand-written SVG + ChartFrame, learner section, teaching / offering / college dashboards, at-risk, settings, platform usage):
                       <feature>.api.ts (typed with backend contracts), pages, hooks
  shared/           ui/ (button, field, select, dialog, data-table, toast, states), api/ (client, errors), forms/, utils/
frontend/e2e/       Playwright specs + helpers   frontend/scripts/  stack, e2e, serve, bundle check, lighthouse, screenshots
frontend/test/      component tests (Vitest + Testing Library + MSW, typed with the contracts)
```

The frontend imports the backend **only** through `@lms/backend/contracts` (the `./contracts` subpath export in
`backend/package.json` → `backend/src/contracts/`). Use `import type` for contract types so no backend
runtime code lands in the browser bundle. This is enforced by dependency-cruiser.

## Frontend rules (step 5b)

- **Imports from the backend**: only `import type` from `@lms/backend/contracts` in code that loads at start-up (the
  shell, `api` modules, hooks). A VALUE import (the TypeBox schemas) belongs in lazy chunks only (route components, the
  lazily loaded `auth.validators.ts`): it pulls TypeBox + all contracts (19 KB gzip) into whatever imports it.
- **One origin, `/api`**: every API route is registered under `/api` (`API_PREFIX` in `app.ts`; the health probes are also at
  the root; `/docs` stays at the root). The browser calls `/api/...`; the dev server / `scripts/serve.mjs` / the Cloud Load
  Balancer forward `/api/*` to the API with NO rewrite and untouched Host, Origin and Cookie. A new route needs no prefix in its
  `routes.ts` (the prefix is applied at registration); tests use `TestClient`, which adds it. `changeOrigin: false` and the `127.0.0.1` target in
  `vite.config.ts` are load-bearing (see the comments there). Production: README "Production routing".
- **UI hiding is cosmetic.** `usePermissions()` (from `/auth/me`) decides what is shown; the API enforces everything.
- **Every data screen** has a skeleton, an empty state and an error state with a retry; destructive actions use
  `ConfirmDialog` and NAME the target; mutations toast and update the TanStack Query cache in place (`setQueryData` /
  patch the cached pages), they do not refetch whole lists. Lists are keyset "load more". Cascading pickers
  (department -> program -> batch -> section) fetch a level only after its parent is chosen, every options request is
  bounded (`limit=100`); never fetch all sections of a college.
- **Forms**: public auth forms use `useSimpleForm` + the lazy validator; everything else react-hook-form + `typeboxResolver`
  (pass `labels` so messages use the words of the form). TypeBox does not know the `uuid` / `date` formats unless they are
  registered (`shared/forms/validation.ts` does).
- **Accessibility (WCAG 2.1 AA)**: real labels, `role="alert"` errors linked with `aria-describedby`, native `<dialog>`,
  visible focus, touch targets >= 44 px on phones, colours only through the tokens in `index.css` (contrast of every pair is a
  unit test). The college colour is applied per theme only where it passes AA (`shared/utils/color.ts`).
- **Budgets** (CI): login page initial JS <= 125 KB gzip, any route <= 150 KB (`pnpm bundle:check`); Lighthouse mobile
  performance >= 90 and accessibility >= 95 on the login page and the members list (`pnpm lighthouse`). Aim for >= 2 points of margin (CI median >= 92) on every listed page; a page below it is fixed at its cause (request chain, long tasks: `offscreen-lazy`, data fetched after first paint), never by the budget. New pages go in `frontend/scripts/lighthouse.mjs`.
- **Design system (UI pass, 2026-12; before / after screens and what is left: `docs/ui-review/README.md`)**: tokens and shared styles (`.card`, `.tabs` / `.tab`, `.brand-logo`) in
  `index.css`; components in `shared/ui`. **The product colour is ONE setting**, `PRODUCT_COLOR` in `shared/utils/color.ts` (applied as `--product` by `app/theme.ts`; the scale is mixed
  from it in CSS); a college colour still overrides the primary. **Palette (2026-12)**: royal blue and navy sampled from the logo, one yellow-orange accent used sparingly (`<Button variant="accent">` = the one main action of a page, the active-item marker, badges, a chart's highlight; navy text on it); a navy area takes the class `on-navy` (redefines the tokens inside). The sign-in background is a light gradient with a rendered still of an open 3D book (`public/brand/login-bg-poster*.webp`, not preloaded: it cost every other page LCP) and, on wide screens without reduced motion / data saver, its video (`login-bg.{webm,mp4}`, lazy after first paint; `login-video.ts`); both are made OFFLINE by the dev-only `tools/login-bg/` (three.js + ffmpeg, README there; not in the bundle). **The logo FILE is never modified** (Step 20): the original, transparent artwork everywhere, no plate, box or shadow (`.logo-wrap`); in the dark theme / a navy area the same file is drawn as a white silhouette by ONE CSS filter in `index.css` (E2E `21-brand.spec.ts` checks transparency in both themes). The common-login handoff keeps the request's port (`commonChoose`; E2E `pnpm e2e:dev-hosts` runs it through the real `pnpm dev` ports 5173 / 3000, stop `pnpm dev` first). E2E `21-brand.spec.ts` fails when the logo is not loaded. Fonts are self-hosted (only Inter is preloaded): `src/fonts/`, cut to Latin-1 and weights 400-700 by `brand-source/make-fonts.py` from the pinned `@fontsource-variable` packages (a new character or weight outside that needs a re-run). **Icons are Phosphor**, one SVG per line in
  `shared/ui/icons.ts`, drawn by `<Icon>`; `pnpm bundle:check` fails if lucide appears. The shell (`app/AppShell.tsx`, `app/shell/`) is a LAZY chunk (the login page has about 2 KB of its
  budget left) and is precached by the service worker; the navigation (`shell/Navigation.tsx`) is a further chunk loaded only when SHOWN (wide screens, or the phone drawer opening).
  **Mobile performance rules learned here**: a loading animation changes `opacity` only (a moving background cost 5-6 points); a long list below the fold gets `.offscreen-lazy`; a big first list is drawn from `useDeferredValue`; a new page gets a line in `shell/nav.ts` and `shell/Breadcrumbs.tsx`. Brand files: `frontend/public/brand/`, made by
  `frontend/brand-source/make-brand-assets.py`. `node scripts/ui-review.mjs <phase>` (in `frontend/`) screenshots every screen per role against the demo college.

## Layer responsibilities (per module, in `backend/src/modules/<module>/`)

| File                     | Responsibility                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<module>.routes.ts`     | URL + method + TypeBox schemas + preHandlers. **No logic.** May import only its controller, schemas and `core/`.                                                            |
| `<module>.controller.ts` | Reads the validated request, calls the service, maps the result to the response DTO. **No DB access, no business rules.**                                                   |
| `<module>.service.ts`    | Business rules and workflows. **Owns transaction boundaries** (opens `db.withTenant` or a transaction). Calls its own repository and _other modules' public services_ only. |
| `<module>.repository.ts` | SQL only (Drizzle). Every function receives the transaction (`Executor`) from the service. Explicit column selection, keyset pagination, no business rules.                 |
| `<module>.handlers.ts`   | Background-job and domain-event handlers for this module (run by the worker). They call the module's service — never a second HTTP layer, never the repository.             |
| `<module>.schemas.ts`    | TypeBox request/response schemas for the module's routes.                                                                                                                   |
| `<module>.model.ts`      | Drizzle table definitions owned by this module (`lms` namespace from `db/lms-schema.ts`).                                                                                   |
| `<module>.errors.ts`     | Module-specific `AppError` subclasses with stable error codes.                                                                                                              |
| `index.ts`               | Public interface: **the only file other modules (and the composition root) may import.**                                                                                    |
| `__tests__/`             | Unit tests (`*.unit.test.ts`: service with a fake repository, no DB) + API tests (`inject()` + real test DB).                                                               |

Wiring: plain factory functions with explicit dependencies (`createUsersService({ db, usersRepo, auditService })`).
No DI framework, no decorators, no classes except error classes. Everything is wired in `composition.ts` (shared)
and `app.ts` / `worker.ts`.

### Checklist: adding a new module `foo`

1. `mkdir backend/src/modules/foo` with all of: `foo.routes.ts`, `foo.controller.ts`, `foo.service.ts`,
   `foo.repository.ts`, `foo.handlers.ts`, `foo.schemas.ts`, `foo.model.ts`, `foo.errors.ts`, `index.ts`,
   `__tests__/` (a handlers stub with a comment is fine).
2. Tables: new numbered SQL migration (RLS enabled + forced, `tenant_id`, composite FKs, policies `TO lms_app`,
   least-privilege grants) **and** the Drizzle definition in `foo.model.ts`. Add the model to
   `backend/test/schema-drift.test.ts` and the table to the lists in `policies.test.ts` / `tenant-isolation.test.ts`.
3. Repository functions take `(tx: Executor, …)`; list queries are keyset-paginated via `core/pagination.ts`.
4. Service opens `db.withTenant(...)`; throw errors from `foo.errors.ts` (extend `NotFoundError`, `ConflictError`, …).
5. Export factories/types/errors from `index.ts`; wire in `composition.ts`; register routes in `app.ts`.
6. Contracts the frontend needs go in `backend/src/contracts/` (not in the module).
7. Tests: service unit test with a fake repository + API test with `inject()`; run `pnpm lint` (layering rules).

## Enforced layering (dependency-cruiser, runs in `pnpm lint` and CI)

Config: `.dependency-cruiser.cjs`. These rules **fail the build**:
- routes may import only their controller, schemas and `core/`
- controller must not import repository, model, `db/`, `drizzle-orm` or `pg`
- repository must not import service, controller or routes
- a module may import another module (and `app.ts`/`composition.ts` may import a module) **only via its `index.ts`**
- `core/` must not import `modules/` or `db/`; `db/` must not import `modules/`; `contracts/` imports nothing else from backend
- nothing in backend imports from frontend; frontend imports backend only via `@lms/backend/contracts`
- no circular dependencies

Test files (`__tests__/`, `backend/test/`, `backend/bench/`) are exempt from the layering rules (they may reach
into internals) but still count for the no-circular rule.

## Roles and authorization model

Exactly three account roles:
- **Step 18 (UI overhaul, ADRs 0038 / 0039, `docs/ui-polish/`)**: the shell is LIGHT (white top bar with the college, breadcrumbs, bell and a small profile menu: profile, settings, appearance, sign out; the sidebar keeps navigation and the course list only; the role is in the profile chip). Navigation is by CAPABILITY, not by role names: `app/capabilities.ts` derives `teaches` / `learns` from `/me/courses`; learner-only entries are marked `learning` in `shell/nav.ts` and the learner sections are guarded by `RequireLearner`; `test/nav-by-kind.test.ts` is the table of who sees what. Status colours have ONE vocabulary (green ongoing / healthy / passed, red paused / overdue / failed, amber pending, blue completed / published, grey not started / closed) in `Badge` and `StatusPill` (`shared/ui/status.tsx`). Course cards use `CourseCover`, drawn from the course code (flat colour, no fetch). Profile details (migration 0106) are the member's own optional fields; staff read a card through the class or the college, audited, and the member can withhold phone and personal e-mail (`visible_to_staff`); the display name is the college's, not editable by the member. The home page heading stays `Welcome, <name>` (tests wait for it). `pnpm demo:enrich` adds demo profile details. Step 19: migration 0107 is taken (profile photos, module `avatars`, ADR 0041; **the next migration is 0108**); tabs follow a change of person by reloading (ADR 0040, `app/identitySync.ts`); the login is a rounded photo-slideshow panel + form of equal height (Step 20: no audience selector, the logo at the top of the form, the same captions for everyone; photos are listed in `features/auth/loginPhotos.ts`, empty = neutral gradient, `docs/ui-polish/login-images.md`); Step 20 also took migration 0108 (one streak, `docs/metrics.md`; **the next migration is 0109**); the dark theme is neutral charcoal with an orange accent; `Avatar` (`shared/ui/avatar.tsx`) draws the default figure, never a letter.
- **Platform Admin**: `users.is_platform_admin boolean default false`. Not a tenant member by default.
  Every action a platform admin takes inside a tenant MUST be written to `audit_log`
  (actor, tenant, action, target, timestamp). (Enforcement path is built in the auth step.)
- **Institution Admin / Member**: `tenant_memberships.role` enum with exactly `'institution_admin' | 'member'`.
  Students, faculty and teaching assistants are all `member`.
- **Identity**: one global `users` table + `tenant_memberships` (a person can belong to many colleges).
- **`profile_type` (student / faculty / staff) is a LABEL, never a permission.** It is for display, filtering and
  reports. A member whose profile says `faculty` can do exactly what any other `member` can; an institution admin
  whose profile says `student` is still an admin. Permissions come ONLY from the account role and course
  participation (tested: `profiles.test.ts`). Never branch on `profile_type` to allow or deny anything.
- **Course-level capability** (a LATER step; no course tables yet) comes from a course participation
  type: `'instructor' | 'assistant' | 'learner'`.
- **Authorization is always checked via permission names** (`'course.edit'`, `'submission.grade'`),
  **never by comparing role strings in route code or in services.** See "Authorization (step 4)".
- Membership status is `active | pending | suspended | removed`. Only `active` members can sign in or keep a session.
- **Academic history is never deleted (step 6b).** A membership is NEVER hard-deleted by the app (`lms_app` has no DELETE on
  `tenant_memberships`): `DELETE /members/:userId` is a SOFT removal (`status = 'removed'`, sessions revoked, the sync closes the
  member's course participations with `removed_reason = 'membership'`). Inviting the same person again brings the SAME membership
  back (pending, then active on accept) and the sync restores the participations. **Tables that hold academic history
  (participation, submissions, attempts, grades, profiles) never cascade from memberships or users: their foreign keys are
  `ON DELETE RESTRICT` and they use soft states** (`status`, `removed_reason`). Only ephemeral rows (sessions, invite tokens)
  may cascade. Member lists hide removed members unless `status=removed` is asked for; an import never touches a removed member.
- **Planned extension (NOT built):** `course.create` is institution-admin-only because faculty and students are both
  `member`. If a college needs faculty to create courses, add a per-membership capability flag (e.g.
  `can_create_courses`) rather than a fourth account role.

## Authorization (step 4)

Full tables (who can do what, every route's declaration): **`docs/permissions.md`, generated** by
`pnpm docs:permissions` from the code. A test (`permissions-doc.unit.test.ts`) and CI (`pnpm docs:permissions --check`)
fail when the committed file is stale: regenerate and commit it whenever permissions or routes change.
- **Where**: `core/authz/` (not a module: it is pure, has no DB and `core/` must not import modules). `catalog.ts` is the
  typed permission union grouped by area, `roles.ts` the role -> permission maps, `policy.ts` is `can(subject, permission,
  resource?)`: **deny by default**, pure and synchronous, O(1) Set lookups, zero queries for account-level checks. A
  course-scoped permission is granted only by `resource.participation`, which the caller resolves through a
  `CourseParticipationResolver` (interface in `core/authz/resolver.ts`, per OFFERING; the courses module implements it:
  one indexed query, cached per request via `forRequest()`) and passes in. A resource of another tenant is never allowed.
- **Every route MUST declare exactly one** of `config: { permission: 'x' }` (or an array = any of them),
  `config: { authenticated: true }` or `config: { public: true }`. `registerRoutePolicy` (an `onRoute` hook) makes the
  app refuse to start otherwise and installs the check as the first route-level `onRequest` hook: it runs right after the
  session is resolved and **before body validation**, so an unauthorised caller gets 401/403, never a validation error.
- **Services re-check resource-level permissions themselves** ("can this user grade THIS submission", "is this member in
  my tenant"). Route checks are coarse; **services are the source of truth** and call `can(ctx, ...)` with the
  `RequestContext`. Never compare role strings.
- **`GET /auth/me` returns `permissions`** (the caller's account-level permission names). The frontend uses them to show or
  hide navigation and buttons; that is cosmetic only, the backend checks every request.
- **Roles**: `platform_admin` (admin host only), `institution_admin` and `member` (tenant host); course participation
  `instructor | assistant | learner`. An institution admin has read-only `content.view` on every course of the college plus
  `report.view`, and **no** `course.edit/publish`, `assessment.create`, `submission.grade`, `grade.finalize` unless they
  participate in that course. `course.create` is institution-admin-only.
- **Hosts**: a session belongs to one host. A platform admin cannot act on a tenant host and tenant users cannot act on
  the admin host (their cookie is ignored -> 401). Platform permissions are never granted on a tenant host (-> 403 for a
  signed-in tenant user). The only cross-tenant access is the audited read `GET /platform/tenants/:id/members`
  (`auditService.withPlatformAdminAccess` writes the tenant `audit_log` AND `platform_audit_log` in the same transaction).
- **Audit entries carry the actor**: `GET /audit` and `GET /platform/audit` return `actorName` / `actorEmail` next to `actorUserId`,
  from the same query (a LEFT JOIN on `users` under RLS; the platform log through `platform_list_audit_v2`). An actor who can no
  longer be read (removed from the college) is "Unknown user"; a platform admin acting inside a college is "Platform administrator";
  a system action has no actor (null). Budgets unchanged.
- **College branding** (`tenant_settings` key `branding`: display name + primary colour `#rrggbb`): public `GET /tenant/info`
  (response is EXACTLY `{slug, displayName, primaryColor}`, pinned by a test; rate limited like every route), `PATCH /tenant/branding`
  (`tenant.manage`, audited with before/after).
- **Tests**: `authz-matrix.test.ts` (every endpoint x caller -> expected status; it is the spec), `route-declarations.test.ts`,
  `core/__tests__/authz-policy.unit.test.ts`. A new route needs a row in the matrix.

### Member and tenant management (step 4)

- **Members** (`/members...`, tenant host): list (keyset on the membership id, filters role/status, `q` = email or name
  prefix), get, change role, suspend / reactivate, SOFT-remove the MEMBERSHIP (status `removed`; the global user and the history are kept), resend invite.
  Role change and suspension revoke that user's sessions in the tenant; every change is audited with before/after.
  An admin cannot demote, suspend or remove themselves (409 `cannot_modify_self`).
- **Last-admin invariant lives in the database** (trigger `guard_last_admin`, migration 0008): a transaction that would
  leave a tenant with no ACTIVE `institution_admin` fails (409 `last_admin`). It takes `pg_advisory_xact_lock(tenant)`,
  so concurrent demotions serialise. The table OWNER is exempt (cleanup / migrations); `lms_app` is not (tested). A new
  tenant may have no active admin until the first invite is accepted.
- **Search** uses tenant-scoped, trigger-maintained keys on `tenant_memberships` (`search_name`, `search_email`, indexed
  `(tenant_id, key text_pattern_ops)`), not global indexes on `users` (measured: docs/benchmarks.md, step 4). `core/search.ts`
  `prefixPattern()` escapes LIKE wildcards: never build a pattern by hand.
- **Mutations are ONE statement** (data-modifying CTEs: lock + update + `auth_revoke_user_sessions` + audit insert).
  The audit module owns the table, so other modules' repositories fold it in with `auditInsertFrom` (audit index).
- **Platform admin** (`/platform/...`, admin host): create college (+ first admin invite in the same transaction), list,
  get, rename (slug immutable, also by trigger), suspend / reactivate (effective at once for sessions: `auth_lookup_session`
  checks the tenant status; the slug cache is cleared on this instance, other instances catch up within `TENANT_CACHE_TTL_MS`),
  `admin-invite` (invite, or promote an existing ACTIVE member: their sessions in that college are revoked and they get a notification email), audit log. They use the hardened `platform_*` SECURITY
  DEFINER functions (migration 0009), which re-check that the actor is a platform admin.
- The tenants module has a second service/repository for this audience (`tenants.platform.*`).

## Job queue (step 5)

Postgres table `lms.jobs` claimed with `FOR UPDATE SKIP LOCKED` (module `jobs`); pg-boss was rejected because it owns
its own schema (no RLS / hand-written migrations / tenant column) - see ADR 0010.
- **Enqueue in the business transaction**: `jobsService.enqueue(tx, { queue, tenantId, payload, ... })` (or a set-based
  `INSERT INTO lms.jobs ... SELECT` in the same CTE) - if the write rolls back, the job never existed. Tenant jobs are
  plain INSERTs under RLS (own tenant only); system jobs (`tenant_id` NULL) go through `job_enqueue_system`.
  After the commit of a set-based insert call `jobsService.notifyEnqueued(queue)`.
- **The worker has no tenant context**, so claim / complete / fail / extend-lease / release / purge are hardened
  SECURITY DEFINER functions (`job_*`; `lms_app` has SELECT + INSERT only). Every function only acts while the caller
  still holds the lease (`locked_by`).
- **Handlers** live in `<module>.handlers.ts`; the handler NAME is the queue name; `run(payload, ctx)` gets
  `ctx.tenantId`, `attempt`, `maxAttempts` and `ctx.signal` (aborted on shutdown / lost lease: a long handler checks it
  between batches). Services open the transaction: a tenant job's handler passes `ctx.tenantId` to its service, which
  uses `db.withTenant`.
- **Retries**: exponential backoff with jitter (`JOB_BACKOFF_BASE_SECONDS`, capped), `max_attempts`, then state `dead`
  (dead letter, kept `JOBS_DEAD_RETENTION_DAYS`; completed jobs `JOBS_COMPLETED_RETENTION_DAYS`; `jobs.purge`).
- **Leases**: a running job renews its lease every third of `JOB_LEASE_SECONDS` (heartbeat); a dead worker's job is
  re-claimed once the lease expires. Graceful shutdown: in-flight jobs get `JOB_SHUTDOWN_GRACE_SECONDS`, the rest is
  aborted and RELEASED (attempt not charged). Keep the grace below `SHUTDOWN_TIMEOUT_MS`.
- **Polling** is adaptive per queue (`JOB_POLL_INTERVAL_MS` -> 2x -> 5x -> `JOB_POLL_MAX_INTERVAL_MS` while empty; back to
  fast at once when a job is claimed or enqueued in the same process; a job enqueued by ANOTHER process (the API) waits at most the
  max interval). Per-queue concurrency: `JOB_CONCURRENCY=imports.process:1,invites.send:4,default:2`.
- **Scheduled handlers** (`everyMs`): the scheduler only ENQUEUES a system job keyed `<name>:<time slot>` (unique), so any
  number of worker instances run each purge once per slot, with retries.

## Academic structure, profiles and bulk import (step 5)

- **Academics** (`/academic-years /terms /departments /programs /batches /sections`): all rules are in the database
  (migration 0011): one current year per tenant (deferrable exclusion), no overlapping terms in a year (`btree_gist`
  exclusion; the extension IS available on Cloud SQL, no trigger fallback is in use), terms inside their
  year, unique codes, immutable parents, archive refused while ACTIVE children exist (409, no cascade), a child cannot be
  created / unarchived under an archived parent, everything `ON DELETE RESTRICT` (hard delete only when unreferenced:
  409 `in_use`). The six entities share one generic repository / controller / routes driven by `academics.entities.ts`;
  every change is one fused statement (4 round trips).
- **Profiles** (`member_profiles`, one per membership): student = register number + batch + section (department derived
  from the batch by trigger; the profile read also returns `programId` / `programName` / `programCode`, derived through the batch; the section must belong to the batch by composite FK); faculty / staff = employee id +
  department. Section moves are within the batch, single or bulk (one statement, one audit entry per student).
  `GET /members` filters by `profileType`, `departmentId`, `batchId`, `sectionId`.
- **Bulk import** (`/imports`): upload (streamed multipart, `csv-parse`, never buffered whole) -> staging table
  `import_rows` -> ONE set-based validation UPDATE (the dry run writes nothing to real tables) -> review
  (`/imports/:id/rows`, `/errors.csv`) -> confirm (`skipInvalid` required when rows are invalid; `updateExisting` optional)
  -> the `imports.process` job applies batches of `IMPORT_BATCH_SIZE` rows per transaction with set-based SQL
  (`import_ensure_users` definer function for NEW accounts, then memberships, profiles, invite jobs, row results in one
  statement; ~4 round trips per 500 rows). Row status flips in the same statement as the writes, so a crash or retry
  never applies a row twice; counts are recomputed from the rows. One queued/processing import per tenant (partial
  unique index -> 409 `import_in_progress`); an import whose job is dead-lettered is failed by `imports.reap`.
  Imports never rename an existing user, new memberships are `pending` + an invite (sent by the `invites.send` queue at
  `INVITE_RATE_PER_SECOND`, never inside the import transaction), suspended members are never touched. Staged rows
  (names, emails) are purged `IMPORT_RETENTION_DAYS` (7) after the import ended; the summary and audit entries stay.
- **Formula injection (column-aware)**: input rejects a cell starting with `=` or `@`, a tab or CR in EVERY column; a
  leading `+` / `-` only in numeric-kind columns (phone) when the rest is digits, spaces and hyphens (`+91 98765 43210`
  ok, `+SUM(A1)` rejected in a name). OUTPUT (error report) always prefixes `'` to any cell that starts with `= + - @ tab CR`.
  The rule and its tests live in `imports.csv.ts`.

## Courses, content and files (step 6)

Full reasoning: `docs/adr/0013-courses-content-storage.md`. Numbers: `docs/benchmarks.md`.
- **Domain**: `courses` (department OPTIONAL) -> `course_offerings` (draft | published | archived) -> `offering_sections` +
  `course_participants` (instructor | assistant | learner; `source` manual | section). Admin-managed participants for now:
  instructors and assistants only READ the class list (`participant.read`; the offering's SECTION list, the filter of the class pages, is read with it,
  adding / removing a section stays `offering.manage`).
- **`scope: 'offering'` routes** (`config: { permission, scope: 'offering' }`): the hook only needs a session; the service
  puts the access CTE (`courses/courses.access.ts`, exported from the courses index) into the SAME statement as the work:
  non-participant -> 404 `offering_not_found`, participant lacking the permission -> 403. Administrators (`course.read`)
  see every offering; `course.edit/publish` still need participation. A new such route needs the CTE, a matrix row and a
  body in `test/offering-scope.test.ts` (that test fails otherwise).
- **Enrolment sync**: triggers (migration 0016) record changed members in `course_sync_pending` and queue ONE `courses.sync`
  job while none is QUEUED (a running one does not suppress the next); the job applies 200 members per transaction and
  deletes them in the same transaction. Manual participants and administrator removals are never touched by it. The apply
  statement probes every table per member by unique key and the batch transaction sets `enable_seqscan = off` (a freshly
  loaded college has no statistics: measured 61 s -> ~10 s for 10,000 students x 200 offerings, docs/benchmarks.md).
- **Content**: fractional `position` keys (`lms.position_between`, move = one row), rich text = validated JSON only
  (`content.richtext.ts`, never HTML), learner outline = ONE statement, locked entries are sent as title + `availableFrom`
  only, video items are refused until Step 7. Copy = one set-based statement (inline up to 500 items, else the
  `content.copy` job); copied items SHARE file rows.
- **Files**: `POST /offerings/:id/files` (signed upload URL) -> browser PUTs -> `POST /files/:id/confirm` (reads the bytes,
  checks size, extension + magic bytes, records SHA-256; **7 round trips, the one documented exception**). Downloads go
  through `GET .../items/:itemId/download` (signed URL; inline only PDF/PNG/JPEG). `STORAGE_DRIVER=local` is refused in
  production; its `/api/storage/*` routes are rate limited and keep CSRF + a Content-Length precheck (413). The
  `files.purge` job deletes a file only when unreferenced AND older than `FILE_PURGE_GRACE_HOURS` (24) counted from the later
  of confirmation and the last removed reference.
- **Frontend**: the builder is its own lazy route with dnd-kit AND button equivalents for every move; the Tiptap editor is a
  separate chunk, prefetched in idle time after the builder loaded, and `pnpm bundle:check` fails if anything but the builder
  can reach it. Dependencies are pinned exactly; Tiptap is 3.31.4 because 3.32.1 was inside the minimum release age.

## Video lessons (step 7)

Full reasoning, versions and numbers: `docs/adr/0015-video.md`, `docs/video-cost-model.md`, `docs/benchmarks.md`.
- **Provider interface** (`core/video`): `VIDEO_PROVIDER=local|gcp|bunny`. `local` (ffmpeg in the worker, HLS served by this
  API with signed tokens) is for **development and CI only** and is **refused when `NODE_ENV=production`** (`assertVideoPolicy`):
  ffmpeg is never shipped in a production image, production uses a managed provider that carries the codec licensing. **`gcp` is built**
  (`core/video/gcp`: Transcoder API, Cloud Storage, Cloud CDN signed cookies on `/video/*`; tested against a fake Google, NOT yet against a real project; MP4 / MOV only);
  `bunny` is a 503 stub. ffmpeg / ffprobe must be on the PATH (pinned build, `.github/scripts/install-ffmpeg.sh`;
  the video tests fail loudly without them).
- **Upload**: resumable and chunked through the API (`POST /offerings/:id/videos`, `PATCH .../upload` with `Upload-Offset`,
  `GET .../upload` = the resume point, `POST .../complete`). The STORED BYTES are the truth about where the upload stands. Every
  route is `scope: 'offering'`, `course.edit`, 4 round trips; the queue job is enqueued in the same statement as the state change.
- **Transcoding** (`video` queue, `JOB_CONCURRENCY=video:1` default): one ffmpeg run, H.264 (CRF 23, veryfast, maxrate-capped) + AAC,
  **fMP4** segments of 6 s (`init.mp4` per rendition), ladder 360/480/720 named for the short side, never upscaled, aligned key
  frames. Untrusted input: `-protocol_whitelist file`, no shell, hard timeout, output only in the job's directory, probe limits.
  Failures carry a readable reason and are not retried; shutdown kills ffmpeg (and waits for it to exit before removing files).
- **Playback**: `POST /offerings/:id/items/:itemId/playback` (`content.view`, same visibility as the outline) -> a session whose
  token is in the URL PATH (`/api/video/play/<token>/<assetId>/master.m3u8`, relative playlist URIs). The local provider also
  requires the session cookie of the SAME user; the validated session is cached per (session, token) for
  `VIDEO_SESSION_CACHE_TTL_SECONDS` (60, bounded): **a revoked session keeps playing for at most that long**; 20 segment requests
  cost 1 statement. Responses carry `Referrer-Policy: no-referrer`; tokens are redacted from logs (tested). The SPA's CSP needs
  `media-src 'self' blob:`. In production the CDN validates signed URLs / cookies and this API is NOT on the segment path.
- **Copy shares the asset** (like files); unreferenced / abandoned videos are purged after `VIDEO_UPLOAD_GRACE_HOURS`, the
  original is deleted `VIDEO_SOURCE_RETENTION_DAYS` after a successful transcode; scratch directories of crashed workers are swept.
- **Frontend**: hls.js 1.7.3 (`hls.js/light`) in its own lazy chunk reachable only from the video item page and the builder
  preview (`pnpm bundle:check` fails otherwise); the page opens with the poster and a Play button and loads the player on
  hover / focus / Play. The player emits `playerEvents` (play, pause, seek, ended, heartbeat); step 8's tracker reports from the player directly (see "Learning progress").
  Captions: up to 5 WebVTT languages per video. The watermark (viewer's name and address) is a deterrent only.

## Learning progress (step 8)

Full reasoning, the integrity story and the numbers: `docs/adr/0016-learning-progress.md`, `docs/benchmarks.md` (Step 8).
- **Storage**: `item_progress` (one row per participant and item; composite FKs `ON DELETE RESTRICT`, so history never cascades).
  `lms_app` has SELECT only; every write is a hardened SECURITY DEFINER function (`progress_heartbeat`, `progress_mark`), called on
  an autocommit connection (`db.withoutTenant`): a heartbeat is **2 round trips** (the session lookup + one call). The rule "an
  active learner of a published offering who can see this item" exists ONCE (`lms.learner_item_access`, migrations 0026 / 0027)
  and a parity test compares it with the outline; instructors and assistants get 403 (a preview creates no progress).
- **Video = unique seconds played**, a PostgreSQL 17 `int4multirange` merged by the database; seeking adds nothing; completion at
  `course_offerings.completion_threshold` (default 90, 50-100) and **sticky**. Other items: `manual` (Mark as done / undo),
  `on_view` (a validated client call), `required` or optional. Course/module percent = completed required / visible required.
- **Integrity**: a token bucket per learner and item (2x real time, cap 10 min, starts at 45 s) cuts impossible claims and counts
  them in `suspicious` (shown to instructors as flagged heartbeats, never an error to the learner); `seq` per player instance makes
  duplicates harmless; the position is last-writer across devices. A forged client can claim up to the bucket: bounded, not provable.
- **Client** (`frontend/src/features/progress/heartbeatTracker.ts`, plain TypeScript, unit tested with fake timers): 30 s heartbeat
  while playing + pause / seek / end / page hide; page hide uses `fetch` with `keepalive: true` (NOT `sendBeacon`: CSRF needs
  `X-Requested-With`); in-memory queue, one request at a time, retry with growing delay, a long backlog merges (never the request
  in flight), 401 / 403 / 404 stop quietly, 409 `video_changed` tells the page. Only a learner's player gets `tracking`.
- **Class view** (`/offerings/:id/progress/class`, `.csv`, `.../learners/:participantId`; instructors, assistants by participation
  and administrators by `progress.view_class`, read only): learners x modules, filters section / status (not started, in progress,
  **behind**, completed) / removed learners (hidden by default), sort, keyset. "Behind" = a required visible item open longer than
  `behind_after_days` (1-60, default 7, per offering) and not done. Percentages are aggregated from the rows, not kept in counters
  (measured; the ADR says why).
- **Archive, not delete**: an item or module with progress is soft-deleted (`deleted_at`); outlines, percentages and the builder
  skip it, history stays, its video cannot be deleted (409). The builder says so from the editors-only `hasProgress` outline flag.
- **Planner rule, again** (the benchmark found two cases): the class statement is one row per learner before any join, the page
  before its module shares, `MATERIALIZED` for steps that must run once; the access rule is a chain of unique-key `LATERAL ... OFFSET 0`
  lookups. `pnpm --filter @lms/backend run bench:progress` (a throwaway college WITHOUT statistics) is the regression check; a new
  progress statement gets the same treatment and the same measurement.
- **Frontend**: My courses (progress bar per course + "Continue where you left off"), course page (overall, per module and per item
  status), item page (Mark as done / not done, `on_view` completes on open), class progress page (lazy route, table, filters, learner
  drilldown dialog, CSV export, the two settings), builder (required + completion rule per item, archive explanation).

## Quizzes and exams (step 9)

Full reasoning, the leakage and integrity story: `docs/adr/0017-assessments.md`. Numbers: `docs/benchmarks.md` (Step 9).
- **Question bank** (`questions` module, `/courses/:courseId/questions...`, `scope: 'course'`): questions belong to a COURSE, the
  permission comes from participation in ANY offering of it (`courseAccessCte`; instructors manage, assistants + administrators
  read). **Editing adds a VERSION** (`question_versions`, immutable: `lms_app` can only INSERT); an attempt points at the exact
  versions it showed. A version has `presentation` (what a learner may be sent) and `answer_key` (never sent before release) in
  two columns. **Option ids are random per option** (12 hex), kept when an option survives an edit (regrades need that).
  Scoring is ONE SQL function `lms.score_answer` (single / multiple with partial credit / true-false / numeric with tolerance /
  short answer normalised / essay manual). CSV import: synchronous, <= 1,000 rows, staged, same `checkCell` formula rules.
  Images: `POST /courses/:id/files` (PNG/JPEG), `question_files` references protect them from the purge; a learner downloads an
  image only through THEIR attempt that shows it.
- **Assessment** = a content item of kind `assessment` (completion `on_submit`; a trigger creates its `assessments` row).
  `assessment_slots` = fixed question or pool `(tag, difficulty, count)`. Copying an offering brings the item with DEFAULT settings.
- **Attempt engine** (all learner calls are definer functions on an autocommit connection = **2 round trips**): `assessment_start`
  (gate, window, attempts, draw, shuffle, server deadline `least(start + limit + accommodation, close)`, 24 h cap when nothing
  limits it), `attempt_read` (no key by construction), `attempt_save` (batch; a change applies only if `(rev, client_at)` is higher;
  `stale` returns what the server has; refused after `deadline + ASSESSMENT_SAVE_GRACE_SECONDS`), `attempt_submit` (idempotent),
  `assessment_me`, `attempt_result` (visibility rules in `results_visible`). One active attempt per learner (partial unique index).
  `attempts_finalize` scores a SET of attempts in one statement; `assessments.sweep` (worker, every `ASSESSMENT_SWEEP_SECONDS`)
  closes attempts past deadline + grace with `SKIP LOCKED`. `lms_app` can UPDATE only the grading columns of attempts.
- **Integrity log**: tab hidden / blur / offline events, informational only; the UI and ADR say what it cannot detect.
- **Accommodations are sensitive**: `reason` is visible only to `assessment.view_accommodations` (instructors, institution admins:
  NOT assistants), never in lists / exports, never in the audit entry (minutes and dates only). A test greps every audit row.
- **Grading / regrade / release / analysis**: `submission.grade` (assistants too), `grade.finalize` (regrade, release),
  `assessment.analyze` (instructors). Regrade (`rekey` only with the SAME option ids, `drop`, `credit`) is one set-based statement
  with a dry run and an audit entry. The score that counts is exposed to step 11 as `lms.assessment_final_scores` /
  `assessmentsService.finalScores()`; NO gradebook is built.
- **Frontend**: the exam screen is its own small chunk. The answer queue (`features/assessments/exam/answerQueue.ts`, plain TS, unit
  tested) saves on change (debounced ~1.8 s), at once on leaving a question / hiding the page / going online / submit, never on a
  timer when nothing changed; it is DURABLE (`localStorage`, written before sending, removed when acknowledged, flushed before
  "Saved" on load); revisions continue from the server's. The paper and the `/auth/me` answer are kept in the browser so a reload while
  the API is unreachable still opens the exam. The countdown uses the monotonic clock from the server time it last received.
  `check-bundle-size.mjs` allows the editor chunk from the question bank as well as the builder.

## Assignments (step 10)

Full reasoning: `docs/adr/0018-assignments.md`. Numbers: `docs/benchmarks.md` (Step 10).
- **Submissions are history**: every hand-in is a new immutable VERSION (`submissions`; `lms_app` cannot update or delete it; the highest
  number counts; foreign keys into submissions / grades are `ON DELETE RESTRICT`). Files: `POST .../assignment/files` (a pending file and a
  DRAFT entry, `assignment_uploads`, ephemeral) -> the browser PUTs to the signed URL (the API streams to disk) -> `.../files/:id/confirm`
  (reads the bytes, checks type against content; **8 round trips, one more than the files confirm: the learner gate**) -> `POST
  .../submissions` (ONE definer call `assignment_submit`: 2 round trips). `request_key` makes a repeated finalize ONE version.
- **Learner calls are definer functions** (`assignment_me`, `assignment_upload_begin`, `assignment_submit`, `assignment_file_access`,
  `assignment_upload_check`, all via `progress_gate`): a non-participant gets 404 `offering_not_found`, a participant who is not a learner
  403, like every offering route (`offering-scope.test.ts` enforces it).
- **Deadline = the server clock.** An upload that BEGAN before the due date and is finalized within `ASSIGNMENT_UPLOAD_GRACE_MINUTES`
  (10) counts on time (`on_grace` on the version). `late_policy` `none` | `allowed` until a hard cutoff; penalty = percent of the MAXIMUM
  points, per started day or once, capped (`assignment_penalty_percent`); stored as `late_seconds`, computed from the policy until the grade
  is RELEASED, then frozen on the grade. Raw, penalty and final are always shown separately; the penalty can be waived with a reason
  (`grade.finalize`, audited WITH the reason). A LATE version replacing an ON-TIME one answers `confirm_late` with the exact figures and
  writes nothing until the same request is repeated with `confirmLate`.
- **Extensions** (`assignment_extensions`) move the due date and the cutoff of one learner; the reason is private like an accommodation's
  (`assignment.view_extensions`: instructors and institution admins, NOT assistants; never in a list, export or audit entry).
- **Rubrics** (`rubrics` module, `/courses/:id/rubrics`, `scope: 'course'`, permissions `rubric.read` / `rubric.manage`): criteria x levels x
  points, versioned (`rubric_versions` immutable, random ids kept through edits). An assignment PINS the version when the rubric is attached
  and cannot swap rubrics once graded. The grade statement checks and sums the selection IN SQL (no read first): 4 round trips. An override
  of the rubric's score needs a reason.
- **Blind grading** (`anonymous_grading`): name, e-mail and register number are NULL in the rows that leave the database (queue, learner, ZIP
  index) until THAT learner's grade is released or the setting is switched off (audited). Learners are addressed by a random `learner_key`
  (`gen_random_uuid()` on purpose: a UUIDv7 would reveal creation order) and show a `anon_code`; the queue is ordered by code or submission time,
  ordering by name is 400 `sort_not_allowed`; a grader's download name is neutral. `assignments.blind.test.ts` is the sentinel test. The first
  open of the queue makes the keys (one more statement, once).
- **Grading** (`/offerings/:id/items/:itemId/assignment/...`, `scope: 'offering'`, `submission.grade` = instructors and assistants; waive and
  release need `grade.finalize`): keyset queue (status not_submitted | submitted | late | graded | released, section, sort), summary, learner,
  grade, release (all or listed keys; only the latest version's grade), staff file download (attachment except PDF / PNG / JPEG).
  `assignmentsService.finalScores()` / `lms.assignment_final_scores` is the interface for step 11 (NO gradebook is built).
- **ZIP**: `GET .../submissions.zip` streams every learner's latest version (`core/zip.ts`, store-only, ZIP64, flat memory) with a formula-safe
  `index.csv`; folders by register number, the anonymous code while blind; every name goes through `safeFileName`, the writer THROWS on an unsafe
  name. Archives are validated by `unzip -t` and Python's `zipfile` (CI requires both; locally they are skipped when missing).
- **Programs and scripts are refused** at the upload of an assignment file (`BLOCKED_EXTENSIONS` on top of the allowlist). **Assignment files
  are the highest-risk path for malware: scanning is NOT built** (see TODO).
- **The copy is idempotent** (migration 0073): the body's `requestKey` (required, one per intended copy) is unique per college; the copy statement records its own answer in `offering_copy_requests`, a repeat is answered
  from it, a reuse for another request or person is 409 `request_key_reused`, a simultaneous twin fails a unique key (nothing written) and is retried once. A new way to start a copy sends a key.
- **Copy** (`POST /offerings/:id/copy`, preview `GET /offerings/:id/copy-preview?sourceOfferingId=`): assessments (settings; the questions within
  the SAME course) and assignments (settings, instructions, attachments as shared files; the rubric within the same course) come along with their
  dates moved by `shiftDays` (default: the difference of the two terms' start dates; adjustable) or cleared (`clearDates`, "after close" visibility
  falls back to manual). NEVER copied: attempts, submissions, grades, extensions, accommodations, drafts, blind keys, progress. The default-row
  triggers are `ON CONFLICT DO NOTHING` fallbacks; the job payload of a large copy carries the shift.
- **Rate limits are per SESSION** (`core/security.ts` `rateLimitKey`: a hash of the cookie), per address only for anonymous requests; a cookie
  that resolves to no session counts against the address in a second limiter (`createBadSessionLimiter`), so forged cookies buy nothing
  (`rate-limit.test.ts`, 60 users behind one address). A saturated database pool is **503 `busy` + `Retry-After: 2`** (not a 500).
- **Frontend**: the learner page is part of the item page chunk (countdown by the server's clock, the late-confirmation dialog, history, grade
  with the penalty on its own line); the builder, the rubrics page and the grading page are lazy chunks (`?learner=<key>` opens one learner; j / k
  move through the queue). A PDF opens in the browser's own viewer in a new tab (`FilePreview`); images and plain text are shown inline; everything
  else is a download. The editor chunk may be reached from the builder and the grading page (`check-bundle-size.mjs`).

## Gradebook (step 11)

Full reasoning: `docs/adr/0019-gradebook.md`. Numbers: `docs/benchmarks.md` (Step 11).
- **ONE calculation**: `lms.gradebook_compute(tenant, offering, mode, participants, explain)` (migration 0040) makes every number: the grid, the
  learner's page, the explanation and the lock snapshot call it. Earned points are exact FRACTIONS (`lms.frac`, an aggregate that only
  multiplies), nothing is divided before the single rounding (`lms.round_frac`, `div` / `mod`: half up, half even, floor, ceil; 0-2 decimals).
  `test/gradebook.calc.test.ts` has every rule and a fast-check property test against a BigInt-rational reference
  (`test/gradebook-reference.ts`): they must agree EXACTLY. Change the rule -> change the reference. The function carries
  `SET enable_nestloop = off` (+ `enable_seqscan = off`, `enable_mergejoin = off`, `work_mem = 32MB`; migration 0042; measured ON and OFF in three
  statistics states: 5-17 % faster in every one, never slower, reasons in ADR 0019); `bench:gradebook` is the regression check and FAILS when the one-learner view at 1,200 learners costs more than 1.5x the one at 500.
  It is `plpgsql` (the plan is cached per session), reads only the learners and items asked for, returns `json` (not `jsonb`) for cells / totals /
  explanation; at most 25 learners read quizzes and assignments by unique-key probes, more read them once for the set (a test compares both paths).
- **Rules**: categories (weight, drop lowest N but never the last, `exclude` | `zero_after_due`), extra credit (adds to earned only, never
  dropped), `weighted` or one pool of points, scaled to `out_of`. A missing manual mark counts as zero only after the item is released or its
  `due_at` has passed; submitted-but-ungraded work is "pending", never zero. The grade band is decided on the ROUNDED final.
- **Items** (`gradebook_items`): a linked assessment / assignment (explicit, with `points`; earned = score / max x points) or a MANUAL column.
  Items are archived, never deleted. The score of a quiz comes from `gradebook_assessment_scores` (released = `results_visible` of the learner's
  own page, per attempt), NOT from step 9's `assessment_final_scores` (manual release only); assignments use `assignment_final_scores`.
- **Learner**: `gradebook_me` (definer, 2 round trips) runs the calculation in `learner` mode: an unreleased item does not exist for the learner
  (no state, no title, no count), final overrides and reasons are invisible, a provisional total has no grade. Locked: the frozen record. After an
  unlock: provisional with an "under revision" notice. Sentinel: `gradebook.learner.test.ts`.
- **Workflow**: `draft` -> `submitted` -> `returned` | `locked`. Edits only in draft / returned. Submitting needs an item, weights of 100 (weighted), a
  scale and every item with marks released. Approve = ONE statement that freezes a version (structure + scale + the learners left out, each with a
  reason) and a snapshot row per learner. `gradebook_versions`, `gradebook_snapshot_rows`, `gradebook_events`, `manual_mark_history` are append-only
  for everyone (trigger; the dev cleanup switches the triggers off and on again). Unlock needs an admin and a reason (audited) and opens version n+1.
- **Self-approval**: college setting `tenant_settings` key `gradebook` `{allowSelfApproval}` (default false). When false the submitter gets 403
  `self_approval_not_allowed` and the refusal is audited (the function RETURNS the verdict so the audit row commits). Allowed self-approvals are recorded.
- **Permissions**: `gradebook.read` (instructor, assistant, institution admin), `gradebook.manage`, `gradebook.override` (instructor),
  `gradebook.enter_marks` (instructor; assistants only in items with `assistants_may_enter`), `gradebook.approve`, `gradescale.manage` (institution admin);
  learners use `grade.view_own`. Offering routes are `scope: 'offering'`; staff calls are ONE statement (the access CTE + a database function) = 4 round
  trips; the learner call 2; the export 4 + 3 per page of 500. A new route needs the CTE, a matrix row, a body in `offering-scope.test.ts` and a budget test.
- **Marks**: `PUT .../marks` (<= 5,000 cells, `expected` = the stale-cell check, answers with the recomputed rows), CSV `mark-imports` (dry run in one
  UPDATE, rows with errors skipped as a whole, matched by register number, columns by item title), overrides (item or final, reason mandatory,
  revoked never deleted, audited WITH the reason). Grid: keyset chunks of 500 by register number, the page appends them.
- **Export**: CSV (apostrophe rule) and XLSX (`core/xlsx.ts`, no library: numeric cells + inline strings, never `<f>`; CI opens it in LibreOffice
  headless) of a locked VERSION in the configured column layout (`gradebooks.export_layout`).
- **Frontend**: the grid (`GradebookGrid.tsx`) is virtualized both ways with `@tanstack/react-virtual` 3.14.22 (own lazy chunk with the page), the ARIA
  grid pattern (one tab stop, `aria-selected`), spreadsheet keyboard, paste from Excel (`gridModel.ts`, unit tested); settings, import, explanation are
  lazy chunks; the learner page says PROVISIONAL in words.

## Dashboards, reports, at-risk and usage (step 12)

Full reasoning, the estimation method and its accuracy limits: `docs/adr/0020-analytics-usage.md`. Numbers and the planner lessons: `docs/benchmarks.md` (Step 12).
- **College time zone**: `tenant_settings` key `timezone` (default `Asia/Kolkata`, validated against `pg_timezone_names`, audited). EVERY day / week / month bucket
  is a LOCAL day (`lms.local_day`, `lms.next_local_midnight`: DST-safe); timestamps stay UTC; the UI formats dates in the college zone (`formatCollegeTime`).
  A zone change affects future buckets only. Settings (zone, at-risk rules, course-health switch / weeks / backlog days, billing definition) live behind `GET/PATCH /analytics/settings`.
- **Activity**: `member_activity_days` (one row per user and local day). `AnalyticsService.noteActivity` is called from an `onResponse` hook (never on the request
  path) and remembers per session "recorded until the next local midnight": at most ONE `lms.activity_touch` per user and day. `/auth/me`, health, media and storage
  requests do not count. No page-view tracking.
- **Rollups** (`rollup_learner_offering`, `_offering_day`, `_org_day`, `_tenant_day`, `rollup_state`; app = SELECT only): triggers write change MARKS
  (`rollup_dirty_participants` / `_offerings`, no grants) in the same transaction as the change; `lms.rollup_run_tenant` expands offering marks, RECOMPUTES a
  bounded batch (`ANALYTICS_ROLLUP_BATCH`, 500) from the source (never deltas), rebuilds the touched offerings' daily rows and the day windows, and deletes only the
  marks it saw. Clock events (a deadline passing, an item opening or becoming overdue) mark their offering. "Data as of" = run time, or the oldest unapplied change.
  Scheduled system job `analytics.rollup` (`ANALYTICS_ROLLUP_SECONDS`, 300). `test/analytics.rollup.test.ts` compares every rollup with an INDEPENDENT TypeScript
  computation after random mutations and random partial refreshes: a new dashboard number needs a mark, a recompute branch and a line in that reference.
- **At-risk** = four transparent rules over the learner rollup (behind via the offering's own `behind_after_days`; missed >= N deadlines; average RELEASED score below
  the college pass mark; no activity for N days), thresholds per college (`tenant_settings` key `atRisk`, defaults in `lms.atrisk_settings`), flags evaluated when
  read (`lms.atrisk_flags`, which must stay a plain inlinable SQL function: no SET clause, settings behind `OFFSET 0`). Evidence (which items, dates, scores) is read
  live for the page shown (`analytics.atrisk.ts` words it). **No risk score, no ranking, anywhere.** Permission `atrisk.view`: instructors and assistants by participation,
  institution admins, never a learner (sentinel tests over every learner response); the admin dashboard shows counts per department only.
- **Dashboards**: learner = ONE definer call about the caller only (`lms.learner_dashboard`, 2 round trips; upcoming 14 days, released grades by NAME, resume, week, a
  private streak); instructor = offering dashboard, teaching dashboard, video drop-off (from the progress ranges, aggregate only), at-risk; administrator = generic report
  tables (`GET /reports/:table`, columns + rows + summary + asOf) that also feed `GET /reports/:table/export?format=csv|xlsx` (<= 100,000 rows, apostrophe rule);
  platform = `GET /platform/usage` (aggregates only, closed months frozen). Staff calls are ONE statement with the access CTE (4 round trips); reports are one statement
  that also returns the zone, the course-health window and `asOf`.
- **Usage metering**: `progress_heartbeat` also adds the NEW unique seconds to `video_watch_days` (same definer call, still 2 round trips); `usage_compute` (billable
  learners = active >= N days and a learner, college setting; video hours; GB = watched seconds x measured bytes/second per rendition weighted by the ASSUMED mix
  `USAGE_RENDITION_MIX`; storage; offerings); `usage_close_due` freezes each college's month two hours after it ends in ITS zone into `usage_snapshots`
  (append-only for everyone, trigger `usage_snapshots_immutable`; a correction would be revision n+1, no endpoint writes one yet). Scheduled job `usage.close_months`.
- **Planner lessons of this step** (each cost a measured multiple, docs/benchmarks.md): aggregate per day, never a correlated count per day; a SQL function with a `SET`
  clause is NOT inlined (so its callers' filters do not reach it); keep a settings lookup out of a row filter with `OFFSET 0`; `jit = off` on the analytics functions;
  `enable_nestloop = off` only where measured neutral (the day windows), NOT on the per-offering unique-key probes. `pnpm --filter @lms/backend run bench:analytics`
  (a scratch database it creates and drops) is the regression check; it needs the migrated schema only, never the dev database.
- **Row locks**: the offering access CTE locks `FOR NO KEY UPDATE` (never `FOR UPDATE`, which blocks foreign-key checks and made a deadlock cycle
  with the rollup refresh: edit holds offering -> waits for its change mark; refresh holds the mark -> FK check waits for the offering). A new lock on a
  parent row takes `FOR NO KEY UPDATE` unless it deletes the row or changes its key (ADR 0020, regression test in `analytics.rollup.test.ts`).
- **Frontend**: hand-written SVG charts (`features/analytics/charts`: bar, line, funnel, heat strip; no chart library, ~300 lines). Every chart sits in `ChartFrame`: a
  summary SENTENCE, "data as of", and the same data as a real table (in the page for screen readers, shown on "Show as table"). Scrollable tables are `ScrollRegion`
  (focusable, named). Text links inside text are underlined (axe). The learner section lives in the home page and loads no chart code (`pnpm bundle:check` fails
  otherwise); the college / offering dashboards use the desktop Lighthouse preset (the third and fourth documented exceptions, with the gradebook grid and grading view).

## Notifications and email (step 13)

Full reasoning, the provider choice, the duplicate-send window and the privacy design: `docs/adr/0021-notifications-email.md`. DNS and sender
setup: `docs/email-deliverability.md`. Numbers: `docs/benchmarks.md` (Step 13).
- **Outbox on our job queue** (`email` module + `lms.notify_fanout`): every email is an `email_outbox` row inserted IN THE SAME TRANSACTION as its event,
  with its `email.send` job; the key is unique **per (event, RECIPIENT)** (a digest has one event key: a key without the recipient emailed 1 of 60
  learners; found by the benchmark, pinned by tests). The worker claims (`email_claim` re-checks suppression, the member's preference, membership,
  quiet hours, expiry), renders, waits for the send-rate token (`EMAIL_RATE_PER_SECOND` PER WORKER PROCESS), sends and marks: 2 statements. Transient
  failure -> queue retry with backoff; permanent (5xx / 400) or last attempt -> `dead`. A deterministic Message-ID narrows (cannot close) the window
  "provider accepted, worker crashed".
- **Providers** (`core/mail`): `EMAIL_PROVIDER=smtp|sendgrid|console|file|none` (`MAILER` is the deprecated alias). SMTP (nodemailer 10.4.1, pinned) is
  first-class; SendGrid v3 is the reference HTTP adapter. Business code never names a vendor. **Bounce webhooks** sit behind
  `BounceWebhookAdapter` (verify signature over the RAW body -> normalised events): SendGrid (ECDSA) is built; Amazon SES via SNS and Zoho ZeptoMail
  are one new file + one registry line in `composition.ts`.
- **Suppression** (`email_suppressions`, global by address, definer functions only): a hard bounce stops ALL mail incl. security; a complaint stops
  all but security; `blocked` / `deferred` are not bounces. The member sees a banner (`GET /me/email-status`); institution admins list / clear THEIR
  members' entries (audited), platform admins all. Reason and time are recorded.
- **Unsubscribe**: non-security mail has `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058) with a signed token (`v1.<payload>.<HMAC>`, 90 days,
  `NOTIFY_SIGNING_SECRET` or HKDF of `STORAGE_SIGNING_SECRET`); a GET changes nothing; security categories never get a token and the API refuses them.
  Unsubscribing turns EMAIL off for one category; the bell stays.
- **Templates** (`core/mail/templates.ts`): typed, HTML + text from one description, every value escaped, subjects single-line, links only from the
  validated slug. **PRIVACY IS STRUCTURAL**: template params are schemas with `additionalProperties: false` and NO field for a mark, score, feedback,
  reason or at-risk evidence; an undeclared param makes the row `dead`. `notifications.events.test.ts` ends with a sentinel over every row and email.
  A new event = audience + `notify_fanout` + a template schema + a line in the sentinel.
- **In-app**: `notifications` (RLS on tenant AND user; the app can only set `read_at`), keyset list, mark read / all. The bell is
  `GET /notifications/unread-count`: **2 round trips**, count capped at 100, ETag + 304 (saves the body, not the query). The browser polls ONLY while
  the tab is visible (60 s +-10 %, 5 min after 30 min idle, stops on 401 / 403): `notificationPoller.ts`. No SSE / WebSocket yet (ADR 0021 says when).
  Platform admins have `platform_notifications`. Retention: read notifications after `NOTIFICATIONS_READ_RETENTION_DAYS`, outbox after
  `EMAIL_OUTBOX_RETENTION_DAYS`, in batches.
- **Events**: triggers in the change's transaction (audit rows -> security mail; released grades; quiz results; extension / accommodation WITHOUT the
  reason; gradebook workflow; video; import; usage month) and the scan `notifications.scan` (`lms.notify_scan_tenant`, ONE statement per college every
  `NOTIFY_SCAN_SECONDS`): assignment reminders 24 h / 1 h only for learners with no submission (at their extended date), quizzes opening / closing,
  results visible by the clock, daily digests (content ONE per course per learner per day; work waiting to be graded) and Monday summaries (at-risk
  COUNTS, course health) at the college's digest hour, keyed by the LOCAL date. A threshold is acted on when it falls in `(scanned_until, now]`, at
  most 24 h back. **Planner rule**: find the few assignments in the window first (`MATERIALIZED`, one row each), then reach the learners by a
  `LATERAL ... OFFSET 0` probe (measured 9.4 s -> 0.36 s without statistics); a new scan statement gets the same shape.
- **Preferences**: 7 categories (`security` mandatory, `learning_deadlines|grades|content`, `teaching_grading|updates`, `admin`), per member, per channel;
  only OVERRIDES are stored; college defaults, quiet hours (default 22:00-07:00, email only, wrap past midnight, DST-safe), digest hour, sender name
  and reply-to in `tenant_settings` key `notifications` (institution admins, audited). A change applies at once, also to mail already queued. A
  college's verified From ADDRESS is set by a platform admin only (provider-side DKIM is JCS's job).
- **Permissions**: `notification.settings.manage`, `email.suppression.manage` (institution admin), `platform.email.manage` (platform admin); members'
  own endpoints are `authenticated`. **Budgets**: the bell 2; list / mark read / preferences read and write 4; settings read 4, PATCH 6 (lock, read, write); suppression
  list / clear 2; public unsubscribe calls and the webhook 1; the platform inbox 2; an invite / resend / reset adds NO round trip (the audit row queues the mail).
- **Frontend** (`features/notifications`): the bell is in the app shell (small, no chart or editor code), `/notifications`, `/me/notifications`
  (preferences), `/settings/notifications` and `/settings/email` (admins), the public `/unsubscribe`, the banner under the header. Shared MSW defaults for
  the bell and the banner live in `test/server.ts` `mockSignedIn()`: a new shell request needs a default there (an unhandled request logs
  "intercepted a request without a matching request handler" and can time a test out).

## Production hardening (step 14a)

Full reasoning: `docs/adr/0022-shared-rate-limiting.md`, `0023-csp-and-key-rotation.md`, `0024-resilience-and-observability.md`. Also: `docs/threat-model.md` (STRIDE per
module), `docs/asvs.md` (ASVS 4.0.3 Level 2, with the gaps), `docs/key-rotation.md`, `docs/slo.md` (SLOs and the alerts to configure), `docs/resilience.md`,
`docs/dependency-policy.md`. The remaining Step 14 sections are in `docs/step-14b-notes.md` (note the cut-off text there).
- **Rate limiting is two-tier and shared** (`RATE_LIMIT_STORE=postgres` is the production default; `memory` in dev / tests). **Local tier** (every route's limit, the
  forged-cookie limiter): decided in memory with NO database call, hits folded into the shared store in the background in batches (accuracy `max + N x max/10`, stated).
  **Strict tier** (`config: { strictRateLimit: { max, windowMs } }`; login, forgot, reset, invite accept per address and per HASHED email, the webhook, the public
  unsubscribe calls, `/csp-report`, `/metrics`): one autocommit statement `lms.rate_limit_hit` per request. The table is `UNLOGGED`: **it is emptied on a crash or a failover
  (intended)**. Keys never hold an address. The limiter's statement is infrastructure: `statementCounter.count` in `test/app.ts` excludes it (`.limiter` counts it,
  `rate-limit.shared.test.ts` pins it), so every endpoint budget below is unchanged. A new anonymous / credential route gets `strictRateLimit`. Redis is a stub (`core/rate-limit/redis.ts`).
- **Signing keys** (`core/keyring.ts`): every HMAC token (playback, deadline receipt, unsubscribe, storage URL) is `v2.<keyId>.<payload>.<mac>`; `SIGNING_KEYS=kid:secret,...`
  (first signs, all verify; one HKDF label per purpose); without it one key `k0` = the old per-purpose key. Tokens of the old format verify while `SIGNING_LEGACY_TOKENS=on`,
  counted by `lms_legacy_token_verifications_total{purpose}`; **flip it off 90 days after the format ships** (the longest token, the unsubscribe link, lives 90 days).
  API and worker need the same ring. A NEW signed token must use `seal` / `open` (never its own HMAC).
  `Cross-Origin-Opener-Policy: same-origin` is in the SPA headers; only `pnpm lighthouse` omits it (`SERVE_OMIT_COOP=1`: COOP zeroes Lighthouse scores).
- **CSP**: ONE policy in `contracts/csp.ts` (`@lms/backend/csp`): no `unsafe-inline`, no `unsafe-eval`, no nonce; `serve.mjs` and the production gateway send `spaSecurityHeaders()`.
  The app styles through the CSSOM only (no `style=""` attribute, no `<style>` element): **a library that injects a `<style>` fails E2E** (Tiptap did: `injectCSS: false` +
  `tiptap-base.css`). `frontend/e2e/support.ts` fails EVERY E2E test on a CSP violation (import `test` / `expect` from `../support`, not `@playwright/test`); a test that provokes one
  calls `expectCspViolation()`. The API sends `default-src 'none'` and `Cache-Control: no-store` unless a route chose its own.
- **Security tests that cover new code automatically**: `test/tenant-fuzz.test.ts` (every route x every caller of college A with college B's ids: no 500, nothing of B in any
  answer, B's tables byte-identical; a new route needs nothing, its TypeBox schema builds the body), `test/sql-concat.unit.test.ts` (an AST check: SQL assembled as text must be on
  `test/sql-concat.allowlist.json` WITH the reason it is safe), `test/log-hygiene.test.ts` (sentinels through real flows: no address, password, token, mark or feedback in a log line;
  a new flow that handles such a value should be added to it).
- **Observability** (`core/telemetry.ts`, a no-op unless `METRICS_TOKEN` or `OTEL_EXPORTER_OTLP_ENDPOINT` is set): HTTP -> service -> database spans (`traced()` wraps every module
  service in the composition root; `db.transaction` spans), metrics by ROUTE TEMPLATE (never a URL, id or address in a label), `GET /metrics` (bearer token, 404 when unset),
  database-state gauges through ONE definer function `lms.ops_metrics()` (counts and ages: job depth and oldest age per queue, outbox backlog, rollup lag, video backlog; cached 5 s;
  aggregate with `max()`), the worker's own port (`WORKER_HEALTH_PORT`, 3001: `/health/live`, `/health/ready`, `/metrics`). No personal data in a span attribute or a label.
- **Resilience**: a deadline on every external call (`withTimeout`; storage, video provider, email, `DB_QUERY_TIMEOUT_MS` 30 s in the API); a circuit breaker on the email provider; when
  it is open `email.send` throws `DeferJobError` and the runner calls `lms.job_defer` (the job waits, the attempt is REFUNDED: an outage never dead-letters mail); storage failures are
  503 `storage_unavailable`, database failures 503 `database_unavailable`, both with Retry-After. The local storage driver treats only ENOENT / ENOTDIR as "missing". A connection
  that dies while a request holds it no longer crashes the process (listener on the checked-out client). Tests: `test/resilience.*.test.ts`, `test/fault-proxy.ts` (reset / refuse / blackhole,
  no Docker), `docs/resilience.md`. `resilience.worker.test.ts` is serial (it kills real processes).
- **Dependencies**: `pnpm audit:deps` (CI job `dependency-audit`, also nightly) fails on high / critical unless `audit-allowlist.json` has an unexpired reviewed exception (90 days
  max); `renovate.json` (3-day age, exact pins, TypeScript < 6.1, PostgreSQL 17, Node 24). A pnpm override fixed `ansi-regex@5.0.0`. osv-scanner is not wired in (TODO).
- **Migrations of step 14a**: 0054 (the rate-limit table and function, `lms.ops_metrics()`), 0055 (`lms.job_defer`). NOT applied to the dev database by the agent: `pnpm db:migrate`.
  Round trips: every budget above is unchanged; `GET /metrics` costs at most 1 statement per 5 s; the limiter's own statements are 0 on a hot route and 1 per key on a strict one.

## Data protection (step 14b-1: parts 1, 2, 3 and 4 built; backups are part B below; load tests and the service worker are NOT built)

Plan approved by the owner (12 decisions, 7 amendments); the rest of 14b is built part by part with a review stop after each.
- **How a member is shown inside a college is decided in ONE place: the view `lms.member_identity`** (migration 0060, `security_invoker`, a plain inlinable join of
  `tenant_memberships`, `users` and `membership_display_overrides`). Columns: `tenant_id, membership_id, user_id, display_name, email, erased`. An override row
  (`tenant_id, membership_id, pseudonym`; `lms_app` can only SELECT it, the erasure functions of the next part write it) makes `display_name` the pseudonym and
  `email` the EMPTY STRING (never NULL: the response contracts say `string`). **Every college-scoped reader of a name or an address joins this view** (alias `u`:
  `JOIN lms.member_identity u ON u.tenant_id = tm.tenant_id AND u.membership_id = tm.id`, or `... AND u.user_id = x` for an actor / author column), never `lms.users`.
  Direct readers of `lms.users` are an explicit list WITH reasons: `test/identity-readers.unit.test.ts` (files) and `test/identity-readers.test.ts` (database functions,
  from the catalog); a new reader fails them until it uses the view or is listed. The search keys (`search_name` / `search_email`) follow the override through two
  triggers (0060), so searching by the real name finds nobody.
- **Migration 0061** recreated the 8 functions that showed names inside a college (`gradebook_config / _explain / _excluded / _queue / _snapshot_meta / _grid /
  _review_action`, `email_suppressions_for_tenant`) and CHECKS ITSELF that each kept its `proconfig`, ACL, SECURITY DEFINER, volatility and owner (`test/migrations.identity.test.ts`
  proves the check by feeding it a broken copy). **A function recreated for any reason must keep every SET clause** (search_path, `enable_*`, `jit = off`).
  The approval snapshot of a member erased BEFORE the approval is written under the pseudonym; a snapshot written earlier keeps what it recorded (the academic record:
  said plainly to the client's counsel in the erasure preview and in `docs/data-retention.md`).
- **The sentinel test** (`test/member-identity.test.ts`): two people with recognisable names and addresses in real data; every GET route is called with the real ids
  as admin / instructor / assistant / learner; before the override the sentinels are seen (the check has teeth), after it they appear in no answer except the listed
  ones, and the whole DATABASE (every text / jsonb / inet column) is scanned for them: the exact list of places that hold a person is pinned (`users`, the search keys,
  `email_outbox.to_email`, `import_rows`, `gradebook_snapshot_rows`). A new place that stores a name or an address fails that test until it is reviewed.
- **Download my data (part 2, migration 0062, module `privacy`)**: `POST /me/data-exports` (body `{password}`: **password re-entry** through `authService.confirmPassword`, a wrong one is counted by the sign-in lockout and
  answers 400 `invalid_current_password`; `strictRateLimit` `DATA_EXPORT_RATE_PER_HOUR`, default 10, per address), `GET /me/data-exports` (own rows only: the RLS policy has `user_id = current_user_id`),
  `GET /me/data-exports/:id/download` (owner only, ready and not expired, a signed link, the download is audited). The request, its `privacy.export` job and its audit row are ONE definer call
  (`privacy_export_request`: person advisory lock, one in progress, at most 3 a day); the worker claims, collects ONE JSON document (`privacy_export_collect`, the only reader), builds a store-only ZIP
  (`privacy.archive.ts`: formula-safe CSVs + `account.json` + a README that says what is NOT in it), stores it with the new `StorageProvider.put` and finishes (`ready`, 7 days, SHA-256, counts) with its audit row.
  `privacy.purge_exports` (scheduled) deletes the objects, then clears the keys; the row stays as the record. Scope: the caller's data in THAT college plus the global account row. Included only when
  RELEASED (the learner's own rules: `lms.results_visible`, `assignment_final_scores.released`); never other people, grader notes, override / waiver / accommodation / extension reasons, the integrity log, the audit log,
  sent e-mail, or another college. Every function takes `p_now`; tests use explicit instants. Budgets: request 3, refused password 3, list 4, download 2. Tests: `test/privacy.export.test.ts` (sentinel test over the
  UNZIPPED bytes, both ways; held-lock race; audit failure injection for request and "ready"; expiry; cross-user / cross-college), the unit tests in the module, `frontend/test/my-data.test.tsx`, E2E `16-my-data.spec.ts` (axe light / dark / 360 px).
  No notification is sent when an archive is ready (the page follows the state); a whole-account export across colleges is not built.
- **Erasure inside a college (part 3, migrations 0063 / 0064 / 0065, module `privacy`, `docs/data-retention.md`)**: the member asks (`POST /me/erasure`, **password re-entry** like the export; counts-only
  `GET /me/erasure/preview`), an institution admin who is NOT the member approves (`privacy.erasure.approve`; the database refuses self-approval), **7 days of grace from the approval** (cancel by either side while `p_now <
  grace_until`; at the instant the execution runs and the cancel is "too late"), an undecided request **expires after 30 days** and the member is told in the bell AND by e-mail (security category: cannot be switched off).
  `privacy_erasure_request / _decide / _expire` write their audit row and their notices in the same call. **Execution** = `privacy_erasure_execute` (worker job `privacy.erasure_run`, every `PRIVACY_ERASURE_SCAN_SECONDS`):
  ONE transaction, lock order request -> membership -> the tenant's last-admin lock (the same order as the demotion trigger: no deadlock), `privacy_erase_core` does the nine items below, then the ledger entry is written AFTER the commit
  (`ledger_at` marks it; a failed append is retried by the next scan, never lost, never "done" without being written). **The last administrator is checked at the request, at the approval and again at the execution** (execution rejects the
  request with `reason = last_admin` and tells the member). **The audit log is append-only for EVERYONE** from 0064 (trigger `audit_log_append_only`; the owner too: a DEV cleanup / test reset switches the trigger off and on again, like the gradebook's):
  the single exception is `privacy_scrub_audit` (no EXECUTE for lms_app), which works only inside an EXECUTING request of the same college, for rows about that member, and only removes the allowlist of `lms.audit_scrub_metadata`
  (top level `ip`, `email`, `toEmail`, `address`, `recipient`; inside `before` / `after` phone, designation, register number, employee id); `test/privacy.audit-guard.test.ts` proves every other way fails (and found a NULL-logic hole in the first
  version of the guard: **a guard condition built from comparisons of possibly-absent keys needs `coalesce(..., false)`**). **Suppressions**: `email_hash` = HMAC-SHA256 under a key of `SUPPRESSION_HASH_KEYS` (HKDF label `lms.suppression-hash`,
  computed by the APPLICATION, never the database), `email_hash_kid` = the key id; the first key hashes, all are tried on a lookup, an old key stays until `privacy_suppression_key_usage()` shows no row with its id (docs/production-config.md).
  **College level keeps the plain address beside the hash** (the global account still exists and can be invited from another college: the suppression must keep working); `privacy_suppression_seal(..., p_drop_plain => true)` is for account
  level (next). **The ledger** (`core/erasure-ledger.ts`, JSON lines, ids only, only the seven known fields are ever written; the GCS ledger writes one create-only object per entry into `ERASURE_LEDGER_BUCKET`; one contract test runs both drivers) and **`pnpm privacy:reapply-erasures --yes`**
  (idempotent; after any restore): `test/privacy.erasure.execute.test.ts` restores an older state and the person is erased again. **`notify_fanout` now refuses a removed member** (0065, self-checking like 0061): before, only the
  event triggers filtered recipients. Tests: `test/privacy.erasure.test.ts` (workflow, last admin x3 incl. held-lock races, races approve/cancel, execute/cancel at 7 days and 7 days minus 1 s, execute/suspension, duplicates, expiry with notices,
  audit failure injection for request / approve / reject / cancel / expiry / execute / scrub, notice privacy, budgets: preview 2, my request 2, ask 3, approve 2, cancel 3, list 4), `test/privacy.erasure.execute.test.ts` (the nine items,
  sentinel sweep over every GET route, the database-wide scan with the allowed places, cross-college byte-identity, the ledger), `test/privacy.audit-guard.test.ts`, `test/privacy.suppression.test.ts`, unit tests for the hasher, the ledger and
  the env policy, `frontend/test/erasure.test.tsx`, E2E `17-erasure.spec.ts` (axe in light, dark and 360 px; the execution needs the 7 days, so it is the backend tests that run it). A reader of audit rows must remember that
  the profile audit rows kept the whole profile row in `before` / `after` (Stop 1's inventory had missed it: found by this part's sentinel scan).
- **Erasure of the GLOBAL account (part 4, migrations 0066 / 0067, `docs/data-retention.md`)**: allowed only when the person has **no membership that is not `removed`** anywhere (active, pending and
  suspended all count; a platform administrator's account is never erased this way). Two doors: **combined** (`POST /me/account-erasure`, password re-entry, a member of exactly ONE college: it makes the college request
  of part 3 with `erasure_requests.with_account = true` plus an `account_erasure_requests` row `waiting_college`; the scan's `privacy_account_sync` makes it due when the college request is `done` and ends it when that one is
  cancelled / rejected / expired, so cancelling the college half cancels the account half) and **platform** (`POST /platform/account-erasures {email}`, permission `platform.account_erasure.manage`: one platform admin files,
  a DIFFERENT one approves, 7 days of grace, 30 days to decide, `GET` list, approve / reject / cancel). `account_erasure_requests` is global (no tenant, no grant for lms_app, definer functions only).
  **Execution** = `privacy_account_execute` (worker: `ErasureService.scanAccounts`, called at the end of `scan`): the per-person advisory lock, the request row, then the rows in the order EVERY other path uses
  (**memberships `FOR NO KEY UPDATE`** by id, then `user_credentials`, then `users`: a held-lock test found that `FOR UPDATE` on the memberships deadlocks with a sign-in's session insert, whose foreign key takes `FOR KEY SHARE`),
  then the memberships are checked AGAIN (a membership created or re-activated meanwhile makes the request `rejected` with `has_membership`); `privacy_account_erase_core` runs `privacy_erase_core` for every college where the
  person has a membership with no override yet (an INTERNAL `erasure_requests` row `source = 'account'`, already `done` and `ledger_at` set: the audit scrub keeps working only inside an EXECUTING request), deletes the
  credentials, revokes and wipes every session, deletes the tokens, pseudonymises `users` (`Former user XXXXXXXX`, address `erased-<id>@erased.invalid`, `erased_at`: the real address is free for a NEW account), scrubs the
  platform audit trail with the same allowlist and drops the plain address of the suppressions (`privacy_suppression_seal(..., true)`: only the keyed hash stays). **`lms.member_identity` and the search keys treat an
  erased ACCOUNT like an override** (pseudonym, empty address), so every college shows only its own pseudonym. **The guard `guard_erased_user`** (BEFORE INSERT / UPDATE OF status on memberships, BEFORE INSERT on sessions
  and auth_tokens; it takes the user row `FOR SHARE` and reads `erased_at` AFTER the lock) refuses an erased account at the database (constraint `account_erased`, mapped to 409 `account_erased` by the error handler: an
  invite that was in flight is a clean conflict, not a 500). **The ledger** has two levels (`core/erasure-ledger.ts`: `college` {request, tenant, membership, user} and `account` {request, user}); `ledger_at` is persisted
  per request and `writeLedger` retries every scan, a torn last line (the process died while appending) is cut off before the next append and ignored by the reader; `pnpm privacy:reapply-erasures` handles both levels,
  an account whose college erasure is still owed is `blocked` (the command exits 2: run it again). Tests: `test/privacy.account-erasure.test.ts` (who may ask, combined, platform path with boundaries, held-lock races
  against a new membership, a re-invite, a late invite, a duplicate request, a sign-in in flight, audit failure injection at every state change and at three points of the execution, budgets 2 / 3 / 2),
  `test/privacy.account-erasure.execute.test.ts` (checklist, academic record byte-identical, a bystander and every other row unchanged, the sentinel sweep as administrator / instructor / learner in EACH of two
  colleges, the database-wide scan with the allowed places listed, the restore with the ledger and the blocked case), `test/privacy.ledger.durability.test.ts` (the owed ledger entry survives a failed writer, a torn
  line, duplicates for the CLI), `frontend/test/account-erasure.test.tsx` + `account-erasures-platform.test.tsx`, E2E `18-account-erasure.spec.ts` (needs the second platform admin `root2@e2e.test`).
  **After an account erasure the row stays** (the colleges' records point at its id, `ON DELETE RESTRICT`): see `docs/data-retention.md` for what stays and for how long.
- **ERASURE CHECKLIST (part 3): all nine are BUILT and each has a test**:
  - [x] Execution revokes ALL of the member's sessions in that college in the same transaction as the override (test: every session row revoked with its address and agent wiped, both cookies 401).
  - [x] The membership is `removed` in that transaction; **nothing can be sent to them**: `notify_fanout` itself refuses a removed member (0065) and `email_enqueue_security`, `notify_unsubscribe_info`, `email_suppression_clear_tenant` already did (tests send every category and template to an erased member: no bell row, no outbox row).
  - [x] Their `email_outbox` rows are blanked (`to_email = 'erased.invalid'`, params `{}`), queued ones are `skipped`, and the sender sends nothing to the old address.
  - [x] `email_events` of those rows lose the address.
  - [x] `email_suppressions` carry the KEYED hash. **Deliberate deviation, to be confirmed by the owner:** at COLLEGE level the plain address stays beside it, because converting it while `users.email` still holds the address would only break the protection against mailing a bouncing address from another college; the plain address goes at ACCOUNT level.
  - [x] `import_rows` of the address are scrubbed; the audit trail loses only the allowlisted keys through the guarded function; rows are never deleted (count asserted).
  - [x] Profile phone / designation / register number / employee id are NULL; search keys follow the override; notifications, preferences and activity days are deleted; the data export archives expire and are deleted.
  - [x] The preview and `docs/data-retention.md` say plainly that gradebook snapshots keep the name and register number as the academic record, flagged for the client's counsel (the screen test asserts the words).
  - [x] Every state change and its audit row are one transaction (failure injection), races use the held-lock pattern, every time decision takes `p_now` and is tested at the boundary, the 30-day expiry notifies in the bell and by e-mail.
- Measured (A/B on two scratch databases, with and without 0061; docs/benchmarks.md has no entry yet): the gradebook grid chunk of 500 learners +9 % (fresh) / noise
  (analyzed), approve +12 % fresh / equal analyzed, one learner's explanation +2-4 ms; all equal at 1,200 learners.

## Backups and the restore drill (step 14b-2, part B)

Full reasoning, targets and procedures: **`docs/backup-and-restore.md`** (RPO / RTO targets are PROPOSED, not measured at size; Cloud SQL point-in-time recovery is the
primary path on GCP, the logical backup the second, independent one). Legal side: `docs/legal-questions.md` (backup windows: PITR 7 days, dumps 30).
- **Scripts** (`scripts/backup/*.mjs`, plain Node, no build; `pg` is resolved from the backend package): `pnpm db:backup --out <dir>` (`pg_dump -Fc` from an EXPORTED SNAPSHOT shared with the
  manifest's exact row counts, `--no-unlogged-table-data`, `pg_dumpall --globals-only --no-role-passwords`, `manifest.json` with SHA-256 and a digest per kind of catalog object, `SHA256SUMS`;
  written as `.partial` and renamed; `--keep-days 30` prunes only folders of its own naming that have a manifest), `pnpm db:restore --backup <dir>` (verifies checksums BEFORE touching the target;
  `RESTORE_DATABASE_URL` only, never `DATABASE_URL`; an existing copy needs `--replace --confirm <name>`; `pg_restore --single-transaction --no-owner`; clears the password fingerprint; compares the
  restored database with the manifest; `--globals`, `--finish` = verify-roles --fix, `db:migrate`, `privacy:reapply-erasures`), `pnpm db:verify-restore`, `pnpm db:verify-roles [--fix]`.
  PostgreSQL 17 tools only (`PG_BIN_DIR`, then PATH; another major is refused: the CI runner image has a 16 client first on PATH). A password is never a process argument and never printed.
- **Roles are the cluster's, not the dump's.** A dump alone loses `lms_app`'s password and its `ALTER ROLE ... SET` defaults (timezone UTC, jit off, two 30 s timeouts: migrations 0001 / 0058). **The
  password-fingerprint trap**: `lms.role_password_state` IS in the dump, so a restored database tells `db:migrate` "password unchanged" about a role of another cluster and the app cannot sign in.
  `scripts/backup/roles.mjs` is the SPECIFICATION of the roles (kept equal to the migrations by `test/backup-scripts.unit.test.ts`); **a migration that changes the attributes or defaults of `lms_app`
  must change it in the same commit**. The catalog and pg_dumpall spell settings canonically (`TimeZone`): compare case-insensitively. `--globals` applies only `ALTER ROLE <our three roles>` lines.
- **The drill** (`test/backup.restore-drill.test.ts`, serial, `pnpm db:restore-drill`, ~45 s): `test/support/scratch-cluster.ts` makes a throwaway second cluster (initdb, scram password
  authentication, its own port; pg_ctl is started with NO pipes or its exit never comes on Windows). The test fails LOUDLY without the PG 17 tools. The story: backup, THEN erase a person, damaged
  backups refused, the dump alone into a hand-made cluster (the negative controls), a proper restore checked by the test's own queries (counts, row-level security enabled AND forced, policies,
  triggers, functions with `search_path`, grants, migrations, foreign keys validated AND no orphan rows, unlogged table empty), `db:verify-restore` with teeth, refusal of a restore over a copy,
  `--finish` with the ledger re-applied, hygiene (no password anywhere). **A new table needs nothing; a new KIND of catalog object that a restore could lose needs a digest in `lib.mjs` `DIGEST_QUERIES`.**
  The two bookkeeping tables (`schema_migrations`, `role_password_state`) have no row-level security and the second is emptied by a restore on purpose (`BOOKKEEPING_TABLES`, `CLEARED_BY_RESTORE`).
- **CI**: `.github/scripts/install-postgres-tools.sh` (PGDG key checked against its fingerprint, `create_main_cluster = false` BEFORE the install so no cluster starts on the service container's port,
  `PG_BIN_DIR` exported) runs in the `verify` and `flakiness` jobs before `pnpm test`.
- **Migration 0068**: the college-level erasure execution locks the membership `FOR NO KEY UPDATE`, not `FOR UPDATE` (a sign-in's session insert holds `FOR KEY SHARE` on it until its commit: the execution
  queued behind every sign-in in flight, the hazard the account level had fixed; `test/privacy.erasure.test.ts`, "against a SIGN-IN in flight", failed before and passes now).
- **Not built / open**: the scheduled backup job and the bucket (GCP step); the size measurement of the RTO; the clone-keeps-roles question on Cloud SQL; objects (files, video) have their own versioning.

## Load-test harness and the production-config doc (step 14b-2, parts C and E)

Full reasoning, the six scenarios, the full-scale GCP procedure: **`docs/load-testing.md`**. Numbers of the reduced local run: `docs/benchmarks.md` ("Step 14b-2 part C"). No application code changed.
- **Plain Node + undici in `loadtest/`** (workspace package `@lms/loadtest`, the only direct dependency is `undici`, pinned exactly; `pg` and `@node-rs/argon2` are resolved from the backend). k6 was checked and is
  not installed (no `winget` / `choco`); the reasons for staying in Node are in the doc (shared helpers, one language, unit-testable, the product's own flows). `pnpm loadtest:test` (node --test: statistics,
  arrival curves, the guard, the HLS parser, the scale flags), `pnpm loadtest:smoke` (all six scenarios at a tiny scale on the E2E stack; CI runs it in the `e2e` job after Playwright),
  `pnpm loadtest:local -- --scale 0.1 --time-scale 0.1`, `pnpm loadtest:seed`, `pnpm loadtest:run`.
- **The guard** (`src/guard.mjs`): seed and runner refuse `NODE_ENV=production` and any host not on the allowlist (this machine + `LOADTEST_ALLOWED_HOSTS`; a production host is never put there); the seed also
  refuses a slug not starting `bench-lt-` and an existing one. No switch turns it off.
- **The seed** puts people and structure in SQL (ONE argon2 hash with the app's parameters for every account) and everything a person would do through the real API as a real instructor (module, 40 questions, an
  exam, an assignment, an ffmpeg video). State file `loadtest/.state/<slug>.json` is git-ignored (it holds the password). It does not clean up (dev: `db:dev:clean`; staging: recreate the database).
- **Honest numbers**: an OPEN model (arrivals at their planned time), each task's start lag and the event-loop delay are recorded, and a saturated GENERATOR fails its verdict (`GENERATOR SATURATED`: the run is not valid).
  `--scale` = people, `--time-scale` = windows, `--cadence-scale` = per-person cadences (autosave 30 s, heartbeat 30 s, think 8 s, bell 60 s). A reduced run that keeps full scale's arrival rates gives `--scale`
  and `--time-scale` the same value and leaves cadences at 1. **Pre-signed-in clients record into the preparation recorder until `measure(clients, recorder)` switches them**: forgetting it left five of six result
  tables EMPTY with "0 failures of 0 requests" (found by reading the first smoke run); the smoke run now asserts that every scenario recorded its key routes.
- **`docs/production-config.md`** lists EVERY variable of `apiEnvSchema`, `workerEnvSchema`, `migrateEnvSchema` and `ownerEnvSchema` (used by, required, default, how to produce it, what production refuses).
  `src/config/__tests__/production-config-doc.unit.test.ts` fails when a variable has no row (or the wrong process), a row names a removed variable, a default differs from the schema, or a promised production refusal
  is not what `assertSslPolicy` / `assertAuthPolicy` / `assertStoragePolicy` / `assertVideoPolicy` / `assertPrivacyPolicy` do. **A new env variable: add it to its schema AND to a table of that page.**
  README has a documentation index.

## Service worker, kill switch and error boundary (step 14b-2, part D)

Full reasoning and what it costs: **`docs/adr/0025-service-worker.md`**. Source: `frontend/sw/sw.js` (a classic-script TEMPLATE with one placeholder, filled by `frontend/vite-plugin-sw.ts` and emitted
as `/sw.js`, no hash in its name), `frontend/sw/sw-retire.js`, page side in `frontend/src/sw/` (`register.ts`, `examLock.ts`, `clearCaches.ts`), `frontend/public/sw-control.json`.
- **Rules (each is tested, and each test was shown to fail against a mutated worker)**: the shell (every navigation) is NETWORK-FIRST, the cache is read only when the fetch itself throws; `/api/*`, other origins,
  non-GET and the worker's own two files are never touched and `safePut` refuses to store them (every worker test fails if anything of `/api` was put in a cache; E2E checks a signed-in browser); a new worker
  never calls `skipWaiting` at install and never `clients.claim()`: the page asks (`SKIP_WAITING`) only when no exam runs in the tab (`acquireExamLock()` in `ExamPage`), and the worker asks EVERY page
  (`EXAM_BUSY?`) and stays waiting if one says yes; sign-out and a 401 delete every cache of the origin; cache names carry the build id (`BUILD_ID` env, else a timestamp).
- **Kill switch**: `/sw-control.json` `{"unregister": true, "deleteCaches": true}`, served `no-cache, no-store, must-revalidate` like `/sw.js` (`serve.mjs` NEVER_CACHED; the production gateway must send the same,
  README "Production routing"). The worker reads it at activation and on EVERY navigation (never throttled: "the next load obeys" is the promise); the page reads it before registering. An order waits for a running exam.
  **`VITE_SERVICE_WORKER=off` at BUILD time** = the app never registers, REMOVES an installed worker itself (idle time, never in an exam) and the build emits the retiring worker for pages that never load (a deleted sw.js would NOT: a 404 keeps the old worker). The page does not rely on the retiring worker: a browser activates it only once the old one is idle. Never await `registration.unregister()` inside a worker's `install`: it deadlocks.
- **Registration** = `load`, then 12 s (`REGISTER_DELAY_MS`), then `requestIdleCallback`; assets are precached through the HTTP cache (hashed names), the shell with `cache: 'reload'`. Why: the first version cost
  Lighthouse 2-5 points on mobile (A/B, same machine); with the delay a 7-run A/B on the Assignment page is 91 vs 91. The login page's initial JS is 124.2 KB of the 125 KB budget: **the entry chunk has almost no room left**.
- **Error boundary and reports**: `app/ErrorBoundary.tsx` (global + the router's default error component), `shared/errors/clientErrors.ts` (5 a minute, 20 a page, each error once, never an `ApiError`), `POST /api/client-errors`
  (module `ops`): public, a NORMAL CSRF route (the exemption list stays at three), closed shape, 4 KB, strict limit 30 / minute / address, NO database access of its own, one log line, `lms_client_errors_total{kind}`.
  Scrubbing is ONE function, `backend/src/contracts/scrub.ts` (SPA import `@lms/backend/scrub`, a subpath export), applied by the browser before sending and by the API before logging.
- **E2E `19-service-worker.spec.ts`** runs a real Chromium: part 2 swaps a second `serve.mjs` (`--dist <dir>`, port 4180, `E2E_API_PORT`) between two copies of the build = a deploy. Never `page.route` for worker traffic
  (it does not see it: use `context.on('request')` and `request.serviceWorker()`), never assert on `window` after a reload without a marker, **never message the OLD worker while waiting for an update to apply** (a worker with an event in progress is not replaced: wait for the page's own reload, `reloadsItself`). Unit tests: `test/service-worker.test.ts` (runs the shipped text against the fake scope
  of `test/sw-env.ts`), `sw-register.test.ts`, `client-errors.test.tsx`; backend `scrub.unit.test.ts`, `client-errors.test.ts`.

## Deadline fairness under load (step 10b)

Full reasoning: `docs/adr/0018-assignments.md` ("Deadline fairness under load"). Numbers: `docs/benchmarks.md` (Step 10b).
- **The deadline is judged by ARRIVAL, not by service time.** `core/deadline.ts` stamps `request.arrival` in the FIRST `onRequest` hook
  (before tenant / session lookups wait for the pool) and `contextFrom` puts it on `RequestContext.arrival`. The deadline-sensitive definer
  functions (`assignment_submit`, `assignment_upload_begin`, `attempt_save`, `attempt_submit`, migration 0038) take `p_arrival` / `p_max_age`
  and use `lms.effective_arrival` (never future, never older than the bounded wait) instead of `now()`. A NEW deadline-sensitive function
  must do the same; never compare a deadline with `now()` there.
- **Receipts**: a 503 `busy` on a route with `config: { deadline: { operation, param } }` carries `Deadline-Receipt` (HMAC, computed without
  the database; bound to session/user, college, resource, operation, arrival, expiry). The retry sends `X-Deadline-Receipt`; a valid one
  gives the retry the receipt's arrival (at most `DEADLINE_RECEIPT_WINDOW_SECONDS`, 600); anything else is ignored. Env:
  `ARRIVAL_QUEUE_WAIT_SECONDS` (30), `DEADLINE_RECEIPT_WINDOW_SECONDS`, `DEADLINE_RECEIPT_SECRET` (or derived from `STORAGE_SIGNING_SECRET`).
  A receipt is BOUND TO THE PAYLOAD (step 10c): `config.deadline.payload` (in the module's `*.schemas.ts`) maps the body to the value that
  is hashed into the receipt (`h`); on the retry the receipt's arrival applies only when the hash matches exactly (checked in a
  `preHandler`, after validation), otherwise the request is judged by its own arrival, silently. A new deadline route needs a
  `payload` function and a changed-payload test. The exam queue FREEZES a refused batch (resent exactly, with its receipt; edits go in a
  NEW batch without it) and `api()` freezes the body of a `retryBusy` call.
- **Frontend**: `api()` takes `retryBusy` (exponential backoff + jitter honouring Retry-After, first receipt kept); the hand-in page and the
  exam page show "Server busy - retrying, your submission time is protected"; the durable exam queue (`answerQueue.ts`) keeps the receipt
  with its queued answers. Every such call must stay idempotent.
- **Migrations of step 10b**: 0038 (applied to the dev DB: a fix is a NEW migration).

## Tenant-isolation rules (most important rules in the repo)

1. Tenant data is touched ONLY through `db.withTenant(tenantId, async (tx) => …)` (opened by services). It opens a
   transaction and sets `app.tenant_id` (and `app.user_id` when given; transaction-local, i.e. `SET LOCAL`).
   Two other entry points exist and cannot read tenant data: `db.withUser(userId, …)` (signed-in user, no tenant:
   platform-admin sessions) and `db.withoutTenant(…)` (plain autocommit connection for calling the SECURITY
   DEFINER auth functions before a tenant is known). RLS makes every tenant table empty in those two.
2. With no tenant set, every tenant table returns zero rows (policies compare against `lms.current_tenant_id()`).
3. The app connects as role **`lms_app`**: `NOBYPASSRLS`, owns nothing, least-privilege grants. The
   `postgres` owner role is for migrations/seed/tests only. Never use the owner URL in app/worker code.
4. RLS enabled **and forced** on every table in schema `lms`; policies are `TO lms_app` with a tenant condition.
   Never write a policy that is `USING (true)` for `lms_app` or PUBLIC (test `policies.test.ts` enforces it).
5. Owner policies (`owner_all`, `TO <owner role>`) exist only when the owner role lacks BYPASSRLS (Cloud SQL).
6. Composite foreign keys include `tenant_id` so cross-tenant references are impossible at the DB level.
   Indexes lead with `tenant_id`.
7. `users` is global but protected by RLS: a user is visible only if they have a membership in the current
   tenant or `id = app.user_id` (optional `withTenant(..., { userId })`). `tenant_memberships` is visible only
   for the current tenant. `audit_log` is append-only for `lms_app` (INSERT + SELECT only).
8. Lookups that happen _before_ a tenant is known (login by email, tenant by subdomain, session by token hash, token
   redemption) use narrow `SECURITY DEFINER` functions (migration 0005), never wider RLS. Hardening rules for every
   such function: owned by the migration role, `SET search_path = lms, pg_temp`, schema-qualified objects, `EXECUTE`
   revoked from PUBLIC and granted to `lms_app` only, narrow documented return columns. A new one needs tests like
   `backend/test/auth.functions.test.ts` (grants, search_path hijack, columns).
9. Explicit transactions wherever tenant data is touched. No tenant-owned table without RLS + tenant_id.

## Authentication (step 2)

Own sessions in Postgres; no third-party auth provider. Modules: `auth` (flows), `sessions` (session store).
- **Tenant from the Host**: `<slug>.<APP_BASE_DOMAIN>` = tenant, `admin.<APP_BASE_DOMAIN>` = platform admin area, anything
  else = no tenant (health probes, docs). Unknown or suspended tenant -> 404. Locally use `*.localhost`. Reserved slugs
  (`admin`, `www`, `api`, …) are blocked by a CHECK. Links in emails are built only from the validated slug + base
  domain, never from raw Host text.
- **Session** = 32 random bytes (base64url) in an httpOnly, SameSite=Lax cookie (`__Host-sid` + Secure in production,
  `sid` locally). Only SHA-256 of the token is stored. Idle (7 d) and absolute (30 d) lifetimes via env. Login always
  issues a fresh token; logout / password change / reset / role change revoke sessions. A session is bound to its
  tenant: it is ignored on any other host. Per-request cost: one indexed query (`auth_lookup_session`) which also
  checks membership is `active`, tenant is `active`, expiry and revocation, and refreshes `last_seen_at` at most every 5 min.
- **Credentials** live in `user_credentials` (argon2id via `@node-rs/argon2`, PHC string, rehash on login when parameters
  change). `lms_app` has NO privilege on it; only SECURITY DEFINER functions touch it. Passwords: 10-128 characters,
  common-password list, NFKC-normalised; no composition rules.
- **Login** is generic on every failure (same error, an argon2 verify always runs, a failure is counted in one statement before the 401 is returned (argon2 dominates the time and runs for unknown emails too)). Lockout: after `LOGIN_MAX_ATTEMPTS` wrong passwords the account is
  locked for 60 s doubling, **capped at 15 min**; attempts while locked are not counted; reset/unlock clears it at once.
  Institution admins unlock members of their tenant (`POST /auth/members/:userId/unlock`), platform admins on the admin host.
- **CSRF**: every POST/PUT/PATCH/DELETE needs an Origin (or Referer) equal to the request host AND `X-Requested-With: lms`.
  Nothing is exempt EXCEPT exactly three routes that cannot send our headers (steps 13, 14a): the RFC 8058
  one-click unsubscribe POST (signed token), the email provider's webhook (signature) and the BROWSER's CSP violation report (`POST /api/csp-report`: public,
  writes nothing, 8 KB, strictly rate limited). A route needs BOTH `config.csrfExempt` AND its path in
  `CSRF_EXEMPT_ROUTES` (`core/csrf.ts`); `route-declarations.test.ts` pins the list. The SPA and dev proxy must send both.
- **Rate limits** (in-memory): stricter per-IP and per-email limits on login, password-reset request and invite accept.
- **Request context**: `registerAuthContext` (core) sets `request.auth` / `request.tenant`; controllers build a plain
  `RequestContext` for services (`contextFrom(request)`); services never see the request. `core/auth-guards.ts` only
  has `requireKnownHost` now: authorization is declared per route (see "Authorization (step 4)").
- **Audit**: login success/failure, lockout, unlock, logout, password change/reset, invite created/accepted go to
  `audit_log` (tenant host) or `platform_audit_log` (admin host, via a definer function). Platform-admin
  access inside a tenant must use `auditService.withPlatformAdminAccess` (audit entry in the same transaction); no
  endpoint uses it yet: platform admins cannot log into tenant hosts in step 2. Never log passwords, tokens or hashes
  (logger redaction + a test that fails if one appears).
- **Email** (step 13, see "Notifications and email"): invites, resets and password-changed mail are rows in the OUTBOX sent by the worker
  (`core/mail` providers; `console` / `file` / `none` are refused in production). The worker MINTS the token when it sends (the outbox never holds
  one). Invite tokens last 7 days, reset tokens 30 minutes, both single-use and stored only as SHA-256.
- **Bootstrap**: `pnpm admin:create --email you@example.com` creates the first platform admin (password from a hidden
  prompt or `ADMIN_PASSWORD`, never from arguments). `pnpm db:seed` gives seeded users `SEED_USER_PASSWORD` and refuses
  to run in production.
- **Cleanup jobs (worker)**: `sessions.purge_dead` and `auth.purge_tokens` (handlers in `sessions.handlers.ts` /
  `auth.handlers.ts`) delete sessions that died, and tokens that were used or expired, more than `PURGE_RETENTION_DAYS`
  (default 30) ago, at most `PURGE_BATCH_SIZE` (default 1000, clamped to 10000 in SQL) rows per statement, looping until a
  short batch (and never more than 100 batches per run). `lms_app` has no DELETE on those tables: the work is done by the
  definer functions `auth_purge_sessions` / `auth_purge_tokens`. The worker runs them every `PURGE_INTERVAL_SECONDS`
  (default 3600) with the fixed-interval scheduler in `core/scheduler.ts` (no overlap, errors reported, stop() waits);
  Cloud Scheduler will trigger the same handlers on GCP. Handlers declare `everyMs` in their `HandlerMap` entry.
- **Dev database hygiene**: `pnpm db:dev:clean --yes --project-ref local` removes benchmark tenants and the
  sessions / auth audit noise from the DEV database (owner connection). It refuses in production, on Cloud Run, for any
  host that is not localhost (or a legacy hosted pooler), for the test databases, and unless the typed confirmation
  (`local`, or the project ref of a remote URL) matches `DATABASE_URL`. `pnpm bench` creates and deletes its own throwaway `bench-*` tenant, so it leaves nothing behind.
- **Threadpool**: argon2 runs on the libuv threadpool, shared with DNS lookups. Hash concurrency is capped
  (`PASSWORD_HASH_CONCURRENCY=2`, bounded queue -> 503 `busy`) and the start scripts set `UV_THREADPOOL_SIZE=8` via
  `cross-env` (it must be set before the process starts). **The future Cloud Run Dockerfile must set
  `ENV UV_THREADPOOL_SIZE=8`** (or run the start script).

## Two-factor sign-in (step 14c: built, parts 0-3)

Full design, decisions and numbers: **`docs/adr/0026-mfa.md`**; procedures: `docs/mfa-runbook.md`. Migrations 0069-0072 (0073 is the offering copy; **step 15 took 0075-0095; the next migration is 0100**) (the agent does not apply them to the dev
database: `pnpm db:migrate`). **`MFA_ENFORCEMENT` is `required` by default and production refuses `off`.** Tests that sign an administrator in with a password alone switch it off in ONE place
(`testEnv` in `test/app.ts`; the E2E stack in `frontend/scripts/stack.mjs`; the benches); two-factor tests switch it back on with `makeApp({ env: { MFA_ENFORCEMENT: 'required' } })`, and E2E
spec 20 uses a SECOND API instance (ports 3101 / 4175, `withStack(..., { mfa: true })`, its own platform admins `mfa-root1..3@e2e.test`).
- **Password sign-in creates no session** for an enrolled person (202 `{step:'totp'}` + a 5-minute SameSite=Strict challenge cookie) or for one who must enrol (202 `{step:'enrol_email'}`);
  `auth_login_complete` refuses both, and `auth_lookup_session` ignores an administrator session without `mfa_verified_at` while enforcement is on. `session_insert` is the ONE session insert.
- **Enrolment** needs the emailed link (30 min, single use, minted by the worker) AND the password. **TOTP** SHA-1/6/30 s, ±1 step, only a later step than the last accepted. Secrets AES-256-GCM
  with the user id as AAD under `MFA_ENCRYPTION_KEYS` (API only); recovery codes keyed HMAC; `pnpm mfa:rekey`. **Losing the keys locks every enrolled person out.**
- **An attempt is charged and audited BEFORE it is checked.** TOTP: 5th wrong 60 s doubling to 15 min, from the 20th one try a day (`lms.mfa_totp_charge`, the one place). Recovery codes have their
  OWN counter (`lms.mfa_recovery_consume`).
- **Step-up**: `config: { stepUp: true }` (or `{ when(request) }`) in the route; a verification UNDER 10 minutes old or `403 mfa_step_up_required`; it applies to whoever has a factor, or must have one
  while enforcement is on. The list is pinned (`test/step-up-routes.test.ts`): **a new platform write needs the flag**, a new sensitive route goes on the list. A wrong code inside a session is 400,
  never 401. The SPA's `api()` opens the dialog and repeats the request by itself.
- **Reset**: platform admins only, filer ≠ approver ≠ person (CHECK constraints too), executed by `mfa.reset_run` 24 h after approval, expires after 7 days, cancelled when the person signs in with the
  factor; execution invalidates the password with the value `!reset` (sign-in treats such an account as unknown). Break glass `pnpm mfa:reset --email` (owner connection).
- **Lock order: person advisory lock -> reset request -> `user_credentials` -> `user_mfa` -> challenge -> sessions** in EVERY function that touches them (a function that can cancel a reset takes the
  first two BEFORE the credentials). Account erasure removes the factor by a trigger on `users.erased_at` and takes neither of the first two.
- **SPA**: every MFA screen is a lazy chunk (`features/mfa`, `shared/mfa`); `pnpm bundle:check` fails if their code or the QR encoder reaches the login load. **The login page has about 0.6 KB of its
  125 KB budget left.** QR: `qrcode-generator` -> SVG (presentation attributes only); `jsqr` decodes it in the test.
- Tests: `test/mfa*.test.ts`, `step-up-routes.test.ts`, `frontend/test/mfa*.test.tsx`, E2E `20-mfa.spec.ts`. A new `mfa_*` function goes on the app or internal list in `auth.functions.test.ts`.

## Common sign-in page (built, ADR 0027)

Full design: `docs/adr/0027-common-login.md`. Migration 0074. The main address (`COMMON_LOGIN_HOSTS`, dev default `localhost,127.0.0.1`; production the apex, off when unset; web build `VITE_COMMON_LOGIN_HOSTS`) is a
fourth host kind `common`: no tenant, NO session lookup, college routes 404 there, common routes 404 elsewhere, the admin host stays separate.
- Password on `/auth/common/login` (shared `verifyPassword`: same lockout, limits, busy queue; platform admins get the generic 401), then the existing challenge with purpose `common_verify`, then a
  10-minute single-use TICKET (cookie `cl`, hash stored). Colleges (active memberships in active colleges only; pending / suspended / removed are never listed) are shown only after that.
- `common_choose` -> a 60 s single-use HANDOFF CODE (hash only; bound to user, tenant, nonce; audit row in the same statement) -> `https://<slug>.<domain>/auth/handoff?code=..#n=<nonce>`
  (built from the registered slug); `auth_handoff_exchange` on the college host = one definer call (credentials row then code row locked), every refusal `401 handoff_invalid`, MFA status carried over.
- Purged by `auth.purge_tokens`. A new `common_*` function goes on the lists in `auth.functions.test.ts`. Forgot-password is not on the common page (the reset link is college-bound).
- Tests: `common-login.test.ts`, `query-budget`, `log-hygiene`, `privacy.export`, frontend `common-login.test.tsx`, E2E `22-common-login.spec.ts`; the demo has a second college (`demo-nilgiri-two`) with the first learner in both.

## Training programs, skills and certificates (step 15, part A: backend only; built)

Full reasoning: `docs/adr/0028-programs-skills-certificates.md`; one page for the owner: `docs/irc-backend.md`; numbers: `docs/benchmarks.md` ("Step 15"); privacy: `docs/data-retention.md`, `docs/legal-questions.md` question 11.
Modules `programs` (programs, stages, batches, learners / trainers, evaluator, monitor, notes), `skills`, `unlock`, `certificates`; migrations 0075-0084 (parts B and C took 0085-0095; the agent applies none to the dev database: `pnpm db:migrate`).
- **Batch enrolment owns only what it creates** (migration 0083, `course_participants.by_program`): removing a learner or trainer from a batch closes only participations `program_apply` created or brought back. An administrator adding, changing or removing a participant takes it over (`by_program = false`).
- **Evaluator**: `lms.program_evaluate` is deterministic, exact comparisons (85 % exactly passes), an append-only snapshot with a reason per rule, a per-learner advisory lock. Skill scores are exact fractions written by the
  `skills.rollup` job from change marks (`skill_dirty`); reads never recompute; `test/training.skills.rollup.test.ts` compares with a BigInt reference (a new score rule changes that reference).
  Migration 0082 (learning completion by unique-key probes, skill evidence read once) came from the 5,000-learner benchmark; `pnpm --filter @lms/backend run bench:training` (a throwaway college, no statistics) is the regression check.
  Migration 0084: without statistics the planner prefers a shorter index to a unique key. Where a lookup must use the key, ask for its last column as a closed range (`col >= x AND col <= x`) with `ORDER BY col` inside an `OFFSET 0` subquery.
- **Unlock rules** are enforced in `lms.learner_item_access` (the gate every learner call uses) and in the content reads, never only in a list; staff are never blocked; an override needs a reason and is audited with it.
- **Certificates**: issued by approval (`requirePlatformApproval` adds a platform step), ONE live per person and program, an immutable record (guard trigger; only revocation changes it), a signature by the key ring's `seal` over ids,
  level and instants WITHOUT the name, a 17-character number with a check character, the public check `GET /api/certificates/verify/:code` (no session, strict limit, `no-store`, a typo / unknown / pending answer the same),
  a deterministic hand-written PDF with a QR code made by the `certificates.pdf` job. A new certificate field goes into the signature payload only with a plan for old records.
  **A revocation survives a restore** (migration 0097): the `certificates.revocation_ledger` job writes ids to the erasure ledger and
  `pnpm privacy:reapply-erasures` revokes again. Screens: issue from the batch page, revoke (reason required) and re-issue on `/training/certificates`.
- **Monitor / notes**: `lms.batch_monitor` is one inlinable function (no CTE, no SET clause); "behind" is the rule of `lms.atrisk_flags` (parity test); no risk score, no ranking. Notes (`learner_interventions`) are private to staff,
  the app can only SELECT and INSERT, the audit row has no text, the erasure core scrubs the text.
- **Privacy**: the data export has the enrolments and certificates; erasure deletes the PDF and scrubs notes, the certificate record stays as the academic fact (counsel question 11); `test/training.privacy.test.ts`.
- **`pnpm program:install --file <definition.json> --slug <college> [--term <id>] [--dry-run]`** (`src/program-package/`, `src/cli/program-install.ts`, example `backend/program-packages/irc.example.json`): owner-side, the guard of `demo:seed`
  (production only with `--allow-production` AND `--confirm-production <slug>`; `PROGRAM_INSTALL_ALLOWED_HOSTS`), one transaction, idempotent per college, code and version, an upgrade is refused, an audit row, structure only (draft offerings,
  no question, learner or mark). `test/program-install.test.ts` proves another college is byte-identical. Installing from the product is deferred (`docs/post-launch.md` section 5).
- **Round trips**: the setup writes of this step use 5-12 statements and the batch / skill / monitor reads 5-6, NOT the usual 4: `test/query-budget.training.test.ts` pins the measured ceilings (a table at the top with the reason);
  fusing them is in `docs/post-launch.md`. A new route of this step gets its measured number there.
- A new table: `db/dev-cleanup.ts` (the demo / bench removal), the drift / policy / isolation lists; a new tenant-owned immutable table's trigger goes on the dev-cleanup trigger list.

## New question types, spoken answers and bulk import (step 15, part B: backend only; built)

Audio: `docs/adr/0029-audio-answers.md`. Privacy: `docs/data-retention.md`. Numbers: `docs/benchmarks.md` ("Step 15 B"). Migrations 0085-0088. Screens: "IRC frontend".
- **Types** (0085): `matching`, `ordering`, `fill_blank` (case and whitespace rules per question), `listening` (audio prompt + items, scored per item), `writing` (needs a rubric), `speaking`. Parts are counted exactly and
  rounded ONCE per question. A manual answer leaves the attempt `submitted` (pending review): every reader of scores takes `graded` attempts only, and `program_evaluate` answers "awaiting review", never zero.
  Rubric grading is checked and summed in SQL; every manual grade writes an `assessment.answer_graded` audit row in the same statement.
- **Recordings** (module `recordings`, 0086): bytes in object storage only; rows written by definer functions only. The server decides the type, size and length from the bytes (`core/audio.ts`). Lock order: learner advisory
  lock -> attempt row -> recording row. Fetch = one function that authorises, audits and returns the key. Mark-then-sweep deletion (`recordings.sweep`); `privacy_erase_core` marks them, so both erasure levels and the ledger
  re-apply cover audio. Signed URLs and storage keys are never logged.
- **Bulk import** (`questions.bulk.*`, 0087): `/courses/:courseId/question-bulk-imports` (CSV or XLSX, 5,000 rows, 5 MB, 500 characters a cell). The request stores the file; the `questions.bulk` job checks it (resumable in batches of 500)
  and, after confirm, creates EVERY question in one statement. Any invalid row blocks the confirm. Idempotent by `requestKey` and by a hash of the parsed cells (one applied import per course and content). The only lock is the
  import's row. Unconfirmed imports are cancelled after 7 days, staged rows deleted 7 days after the end. Skill tags in a file need `skill.manage` AND `question.manage`. `core/xlsx-read.ts` reads untrusted XLSX: bounded, nothing
  evaluated, a formula cell comes back as `=...` and is refused. The synchronous `question-imports` (1,000 rows) is unchanged except that an over-size file is now refused.
- **Uploads read as a stream must check `stream.truncated`**: the multipart size limit cuts a stream off without failing it.
- **The paper draw** (`lms.assessment_draw`, 0088) reaches each question and version by key: it was quadratic on a large bank without statistics (2.5 s to start an attempt at 5,000 questions). `bench:question-types` is the regression check.
- **No new server cache**: nothing here is read often enough to need one; attempt state and scores are never cached.

## Part B follow-ups (step 15 C, step 0; migrations 0089, 0090)

- **Skill scores use the exact fraction** (0089): `lms.skill_earned` counts a partial mark in units of 1 / 232792560 (lcm 1..20) and `skill_evidence` divides once; a mark that is not
  `round(points * right / total, 2)` (regrade credit, a person's mark) is the mark itself. A pooled sum of several rows is rounded at 12 places before it is compared or shown.
- **A recording started before the close counts** (0090) when confirmed within 2 minutes of it (close = deadline, or the hand-in when earlier): `recording_finish` then names it in the answer
  and puts the question back before a grader; never over a later take or a given mark. It takes the attempt row `FOR NO KEY UPDATE`.
- **Question imports** take cells starting `= + - @` as text (a real spreadsheet formula cell is still refused); every CSV export goes through `core/csv` (`test`: `csv-writers.unit.test.ts`).
  Member and mark imports keep their old input rules. The bulk import has numeric (`9.8`, `9.8|0.1`, `9.8|5%`) and short-answer (`a|b`) rows.
- **Operation log lines** (`core/oplog.ts` `startOp`): member import, bulk question import, manual grading (quiz and assignment): start / finish / fail with ids of the college and object,
  counts and duration; never a name, text, mark, URL or an error message.
- **`GET /offerings/:id/items/:itemId/page`** (module `pages`) answers an item page in one request (item, own progress, and the view's own data); it composes the public service methods and
  decides nothing. The SPA's `app/headStart.ts` starts the data requests of the learner pages together with their chunks: **a changed path or query string in those feature API calls must be
  changed there too** (`frontend/test/head-start.test.ts`).

## XP, leaderboards, recommendations, program numbers (step 15 C: backend only; built)

Full reasoning and limits: `docs/adr/0030-xp-ledger.md`. Numbers: `docs/benchmarks.md` ("Step 15 C"). Modules `rewards` (XP, streaks, badges, boards), `recommendations` (placement, gaps, suggestions), `cohorts` (program / batch numbers);
migrations 0091-0095 (**the next migration is 0100**; not applied to the dev database by the agent). Permission `reward.manage` (institution admin).
- **XP**: triggers write `xp_events` in the change's transaction; `rewards.award` turns them into `xp_ledger` rows (unique per learner, source type, source id; append-only for everyone except an executing erasure). Totals, streaks
  and badges are derived and rebuilt by `pnpm rewards:rebuild --slug <college>|--all`. Assessment XP only once the result is visible to the learner. A new kind of award is a new event source, never a direct ledger insert.
- **Lock order**: `rewards:<tenant><membership>` -> `xp_events` rows -> `learner_rewards` row (learners in membership order; the erasure core takes the same lock after its request and membership locks);
  `board:<tenant><kind><board>` for a board rebuild (marks deleted BEFORE the data is read); `pstats:<tenant><program><batch>` for a numbers rebuild. All transaction-scoped.
- **Days** are college-local; every time decision takes `p_now`.
- **Boards**: read from `leaderboard_rows` only; names opt-in through `lms.member_identity`; the only caches are the board head (valid while version and refresh time match) and recommendations, both keyed by tenant, 30 s.
- **Program numbers**: rollup rows only, `asOf` on every answer, `COHORT_MINIMUM` 5 applied where read.
- **Privacy**: all of it is in the data export and is deleted by `privacy_erase_core` (`test/rewards.privacy.test.ts`); a new per-learner table of this area goes into both.
- Round trips are pinned in `test/query-budget.rewards.test.ts`; `bench:rewards` is the regression check.

## Part C hardening (step 15 D; migration 0096; **the next migration is 0100**: 0097 is the certificate revocation ledger, 0098 the listening replay limit)

- Every Part C reference has a composite tenant foreign key (`test/rewards.hardening.test.ts` proves each refusal with RLS bypassed). Board tables have generated `batch_ref` / `program_ref`
  columns for it: **an `INSERT ... SELECT *` into them fails; name the columns.** A new reference gets a composite key in the same migration.
- A membership that is not `active` is filtered at READ time (boards incl. the cached head, recommendations, program head counts). Program rollups store `member_ids`; a stale scope answers
  `updating: true` with the live head count only, and is rebuilt first. No trigger edits rollups or board versions (deadlock with a running rebuild).
- `test/resilience.rollups.test.ts` kills real worker processes mid-job; `test/rewards.observability.test.ts` and `test/rewards.account-erasure.test.ts` cover spans / counters and account erasure.
- A migration reports what it cleaned with `RAISE WARNING` (the runner prints it).

## IRC frontend (built)

The screens in one page: **`docs/irc-frontend.md`**; stages and decisions: `docs/irc-frontend-progress.md`; the recorder: `docs/adr/0031-audio-recorder-and-upload.md`.
- A new area of screens is ONE lazy section route (`/x`, `/x/$`) with a lazy chunk per page and a `preload(queryClient, pathname)` called by the route loader
  (`features/learning/LearningSection.tsx`): the router must not grow with each page. A controlled checkbox saved by a mutation keeps the choice in local state.
- Exam inputs of the newer types: `features/assessments/exam/types/` (lazy, fetched when the paper opens). An upload of a recording lives in `recordingUploads.ts`, never in a screen.
  The SPA's `Permissions-Policy` allows the microphone to its own origin only (`contracts/csp.ts`).
- Trainer screens: `features/trainer/` (section `/trainer`). The cross-course marking queue is `GET /me/grading-queue` / `/me/teaching-options` (assessments module).
  Display names of question types come from `typeName()` (`assessments/labels.ts`). The import page states the
  server's limits; `frontend/test/trainer.test.tsx` fails when they drift.
- The question editor (`assessments/bank/editor/`, lazy dialog, `?new=<type>` opens it) writes every type and previews with the exam's own
  `exam/AnswerInput.tsx`: a new type or a new input goes into both. Its audio limits are stated in the frontend and pinned by `question-editor.test.tsx`.
- Administrator screens: `features/training/` (section `/training`; a page needs its line in `TrainingSection`'s `pageFor` / `NEEDS` / `preload`). Writes go through
  `useWrite` (`parts.tsx`). Anything exported from the browser goes through `csvCell` (`training/export.ts`). An error toast stays until closed and can cover a
  button at the foot of a page: an E2E walk dismisses it.

## Recording safety and limited listening prompts (step 15 E)

Full reasoning and the honest limits: `docs/adr/0031-audio-recorder-and-upload.md`; the device copy: `docs/data-retention.md`.
- An unsent take is kept in IndexedDB (`exam/types/takeStore.ts`) and deleted on save, hand-in, close, sign-out / 401 (`sw/clearCaches.ts`), another user and
  expiry: **anything else a page ever keeps about a person on the device needs the same deletion paths and a test for each.** Hand-in waits for uploads (`handIn.ts`).
- Listening: `maxPlays` / `transcript` / `showTranscript` per question version; plays are counted only by `lms.attempt_audio_play` (migration 0098), and `attemptFile`
  refuses a limited prompt while an attempt that limits it is open. A new way to hand a learner a question's file must keep that refusal.
- E2E spec 24 runs on Chromium, Firefox and WebKit (`playwright.config.ts`); only WebKit may be unable to record.

## Program editing and per-learner unlock (step 15 E, stage 5; migration 0099; **the next migration is 0100**)

- A program is SOFT deleted (`deleted_at`), refused while a learner is enrolled: **a new reader of `training_programs` / `training_batches` for a screen filters deleted programs**
  (certificates keep joining them on purpose). `updateBatch` asks about the program inside its own UPDATE, after the batch lock.
- `unlock.override` (instructor, assistant, institution admin) opens locked content for one learner, with a reason and an optional `expiresAt`; `lms.unlock_blocked` and the
  outline's `openedForYou` both honour the end. The learner is never sent the reason.

## AI Skills Lab (step 16, parts 1-3: built; part 4 not)

Full reasoning: `docs/adr/0032-ailab.md`; one page: `docs/ailab.md`; retention: `docs/data-retention.md`. Migration 0100 (**the next migration is 0103**; not applied to the dev database by the agent).
- ONE module `modules/ailab` (sub-folder `llm/`; later `prompt/`, `data/`, `security/`), tables `ailab_*`, permissions `ailab.use` (every member) / `ailab.manage` (institution admin). The college switch is `tenant_settings` key `ailab` (OFF by default); every route checks the permission AND the switch.
- **Every model call goes through `ailab.gateway.ts`** (burst limit, gate + budget reservation in ONE statement, the call with no connection held, cache put + log, refund on failure). A feature never calls `core/llm` itself. `core/llm`: `LlmProvider` (`gemini` plain fetch, `mock`), `guard.ts` (timeout, retry, breaker, semaphore). Errors `ailab_llm_unavailable` (503), `ailab_budget_exceeded` (429); no provider text or prompt ever leaves the server.
- **Untrusted text**: user and document text only in the user turn inside a delimited block; model output is shown as plain text only. Hidden gold questions have no field in any learner response (sentinel test).
- **Privacy**: what a person types is personal data: export (`ai-lab-*.csv`), `privacy_erase_core` step 12, 30-day purge `ailab.purge`. The call log has no text column. A new lab feature that stores text goes into the export, the erasure step and `docs/data-retention.md`.
- **Rate limit and budgets**: round trips pinned in `test/query-budget.ailab.test.ts` (5 for a read: the gate statement). Tests that call the lab repeatedly reset the burst window: `t.app.modules.ailab.limiter.strict = createStrictLimiter({ shared: null })`.
- Seed: `pnpm ailab:seed --slug <college> [--dry-run]`; smoke: `pnpm ailab:llm:smoke` (one real call only with a key and model). Not built: usage snapshots for the lab (`docs/post-launch.md` section 7).

- **Part 2, the Prompt Arena** (migration 0101, `modules/ailab/prompt/`, ADR 0033, `docs/ailab.md`): `transform` and `defend` challenges with up to 12 cases, graded by plain-code checkers over a CLOSED shape (`json_fields | exact | contains_all | not_contains`; staff never write a pattern). A run is **202 + the job `ailab.prompt_run`**: the run, its cases and the job are one transaction, N calls are reserved in one statement, one active run per member (partial unique index), 8 s cooldown, idempotent by `requestKey`. The worker goes through `gateway.runReserved` (the Part 1 cache / guard / log, no second path); a case's refund is in the SAME statement that settles it (exactly once, also after a killed worker); `ailab.prompt_sweep` fails stuck runs. **Lock order: challenge -> run -> run_cases -> member budget -> college budget.** Score = `round(100 * passed / total * min(1, target / estimate))` in integers, estimate = `ceil(chars / 4)` (always labelled an estimate). **Hidden cases and `hidden_context` are never SELECTED for a learner** (a SQL `CASE`, sentinel test). Cases and rules lock once a real run exists. Prompt text is personal data: export `ai-lab-prompt-runs.csv`, `privacy_erase_core` step 13. The mock provider answers with the user text when the system text holds `[mock:echo]` (E2E and tests only). Seed content was NOT validated against a real model. Frontend: lazy chunks `PromptArenaPage`, `PromptChallengePage`, `PromptManagePage` behind `/ailab/prompt`, `/ailab/prompt/<id>`, `/ailab/manage/prompt`; E2E spec 27.
- **Part 3, Power BI & Data Analytics** (migration 0102, **the next migration is 0103**; `modules/ailab/seeded/` + `data/` + `data/project/`, ADR 0034, `docs/ailab.md`, student guide `docs/ailab-powerbi-student-guide.md`): the SEEDED-challenge engine is generic (Part 4 reuses it): a code `ChallengeDefinition` registry, seed = HMAC-SHA256(`AILAB_SEED_SECRET`, tenant|member|challenge|seedVersion) into sfc32 (never `Math.random`), datasets are NEVER stored (an in-process LRU may hold the answer key), the expected values come from re-parsing the generated CSV text with exact decimals; **a generator change must bump the definition version** (the golden-digest test says so). Attempts: ONE atomic statement checks the cap and inserts (`ON CONFLICT DO UPDATE ... WHERE used < cap`), idempotent by `requestKey`, results only per question (never a value); the staff answer-key lookup writes an `ailab.answer_key_viewed` audit row. **The project inspector** reads a zipped `.pbip` with an in-house, bounded ZIP reader (5 MB, 2,000 entries, 20 MB uncompressed, no nested archives, never to disk, `stream.truncated`), parses TMDL / TMSL and PBIR / legacy `report.json`, scores a 100-point deterministic rubric, stores only the SHA-256 and the report (measure names and DAX: in the export and the erasure core step 14; 30-day purge). An unreadable layout gets a reason and NO score. **Verified only on hand-written fixtures: no file saved by Power BI Desktop was available** (docs/ailab.md says what is not verified). The mock LLM provider FAILS CLOSED in production / Cloud Run (`mockIsBlocked`): `aiAvailable: false`, 503 `ailab_llm_unavailable`, the `[mock:echo]` marker inert. `AILAB_SEED_SECRET` is required in production (rotating it changes every learner's data). Staff can duplicate a prompt challenge (`POST .../duplicate`). Frontend: lazy chunks `DataHomePage`, `DataChallengePage`, `DataManagePage` behind `/ailab/data`, `/ailab/data/<id>`, `/ailab/manage/data`; E2E spec 28.

- **Part 4, the Security Lab** (migration 0103, **the next migration is 0104**; `modules/ailab/security/`, ADR 0035, `docs/ailab.md`): NO code execution anywhere; a rules-of-engagement gate (`SECURITY_RULES_VERSION`, 403 `security_rules_required` on every other route); SOC logs (reserved documentation addresses only), secure code review (5 of 8 text snippets per member, explanation only after all three parts right or the cap used) and an offline CTF (flag `JCS{16 hex}` HMAC per member, constant-time compare, 10 wrong guesses lock a puzzle 15 minutes, the guess text is NEVER stored; `POST .../flags/:puzzleId` has a strict rate tier). Reuses the Part 3 seeded engine and atomic cap; a learner never gets an expected value, a flag or a key (sentinel tests); staff answer-key lookup is audited; export `ai-lab-security-*.csv`, erasure step 15. Frontend: `/ailab/security`, `/ailab/security/<id>`, `/ailab/manage/security`; E2E spec 29.

- **Part 4b, progress, the staff summary and the demo kit** (no migration; ADR 0036, `docs/ailab.md`, `docs/ailab-demo.md`): `GET /ailab/progress` (`ailab.use`) and `GET /ailab/manage/summary` (`ailab.manage`) are computed on read (4 round trips each). LAB level = Not started / Aware / Practitioner (>= 2 challenges best >= 60, or all when fewer than 2) / Proven (all >= 80); the constants are `PROGRESS_RULES` (`contracts/ailab-progress.ts`); `levelOf` is the one rule, SQL only counts; the RAG percentage is the integer `(200 * hits + total) / (2 * total)` in SQL and TypeScript. The summary returns grouped counts, never a member id, and a domain with fewer than 5 attempted members returns only its head count; college level only (no batch filter). Security attempts count only with the CURRENT rules acknowledged. Demo kit: `pnpm ailab:validate-seeds --slug <college>` (good vs lazy reference prompts through the staff try path, refuses the mock; **a model id with underscores fails as `ai_unavailable`**), `pnpm ailab:warm`, `pnpm ailab:seed --slug demo-<x> --demo-activity` (synthetic rows, demo slugs only, removed by `demo:reset`); screenshots `docs/ui-review/ailab/` from `pnpm e2e:demo ailab-screens`. The CLI tools read `backend/.env` for the model settings. E2E spec 30.

- **Part 4c, the IRC program package for the four lab domains** (data and docs only): `backend/program-packages/ai-industry-ready.json` (code AIIR) with one question CSV per course (bulk import) in `ai-industry-ready-questions/`; lesson texts `docs/ai-industry-ready-lessons.md` (the package format has no item body and no link kind); setup click path `docs/ai-industry-ready-setup.md`; `docs/ailab-bridge.md` is a DESIGN only (lab results do not count toward skills, XP or certificates). `program:install --file` is relative to `backend/`.

- **Step 16 audit and polish** (migration 0104; `docs/ailab.md` "Audit and polish", `docs/ui-review/ailab-polish/`): lab route plugins keep the `rejectUnstorableText` hook (`core/unstorable-text.ts`); new lab screens are built from `features/ailab/components/`; `pnpm e2e:demo ailab-screens` also checks 360 / 768 px.

## Professional Track curriculum (step 17: content, loader, two screens)

Full reasoning: `docs/adr/0037-curriculum-loader.md`; report and checklist: `docs/curriculum/`. Migration 0105 (**the next migration is 0106**).
- **Content is files** in `backend/program-packages/ai-industry-ready-pro/` (program code AIIR-PRO; the starter package AIIR is not edited). Biome formats the Markdown: front-matter lists need a blank line around them.
- **From `backend/`**: `pnpm curriculum:check [--stats]`, `pnpm curriculum:snippets` (never the dev database), `pnpm curriculum:pro:install --slug <college> [--as <admin e-mail>] [--dry-run] [--demo-activity]` (production needs `--allow-production --confirm-production <slug>`).
- **Idempotent** by `lms.curriculum_keys` content hashes; a new kind of installed object gets a stable key. It never deletes, and does not rename modules.
- **Exit-exam questions are held out** (their own tag): a practice quiz must never draw them.
- Rich text allows `codeBlock` and tables (server validation, reader, editor). Module `curriculum`: `GET /curriculum/path` (learner), `GET /curriculum/manage` (`training.manage`, numbers under 5 learners hidden); screens `/ailab/path` and `/training/curriculum`.
- No human expert has reviewed the content or the answer keys (`docs/curriculum/key-audit.md`).

## Backend design review (after 14c)

`docs/system-design-review.md`: consistency, every route's rate-limit tier, caching, resilience, observability, lifecycle, scalability, and the prioritised follow-ups. Rules it added:
- **Every route's limit tier is a committed table** (`backend/test/rate-limit-tiers.txt`): a new route or a changed limit fails `rate-limit-tiers.test.ts` until it is written down (`vitest -u`). A public
  route needs more than the default limit.
- **`TRUST_PROXY=true` needs `TRUST_PROXY_HOPS`** in production: without a hop count a client chooses its own address.
- The strict limiter waits 1 s for its store, then counts per instance. 429s are counted in `lms_http_rate_limited_total{route}`.
- **Sign-in limits** (`core/auth-rate-limit.ts`, `sign-in-limits.test.ts`): per address 300 attempts and 150 FAILURES a minute (once reached, every sign-in from that address waits), per e-mail 5; the other
  credential routes (codes, reset request, invite acceptance) keep `RATE_LIMIT_AUTH_PER_IP` = 10. A test that relaxes sign-in limits relaxes all three.
- **A full password-hash queue** is `ServiceBusyError` (503 `busy` + `Retry-After`), refused BEFORE the sign-in limits count it (`limit.admitHashing`); the login page and the code step retry 3 times with
  jitter (`shared/api/signInRetry.ts`). Tests: `test/sign-in-busy.test.ts`, `frontend/test/sign-in-busy.test.tsx`.
- Open P0 / P1: verify the hop count on GCP; full-scale load test.

## Client demo (`pnpm demo:seed | demo:reset | demo:video`)

`backend/src/demo/` (guard, in-process runtime, data, seed, removal, lecture upload) + `src/cli/demo.ts`; script and checklist in **`docs/demo-walkthrough.md`**. Needs PostgreSQL and ffmpeg, no running app.
- **Guard** (`demo/guard.ts`, the load-test rules): never production / Cloud Run, database hosts on this machine or `DEMO_ALLOWED_HOSTS`, slug `demo-*`.
- The owner connection inserts only the college and accounts, then AGES dates; everything else goes through the real routes and job handlers. Jobs of other colleges are deferred, never run.
- Two-step sign-in is never switched off: the admin is enrolled through the product flow; secret and recovery codes are saved in `.demo/` (git-ignored).
- `demo:reset` uses `deleteTenantCascade`: **a new tenant-owned table goes into `db/dev-cleanup.ts`** (`test/demo.seed.test.ts`, serial, fails when a row of the college survives in any table with `tenant_id`).
- A UI label or flow named in the walkthrough that changes needs the walkthrough changed.
- **Tests**: `test/demo.seed.test.ts` (serial) holds the EXACT people and objects, written out by hand: a change to the seed changes it. `pnpm e2e:demo`
  (`frontend/e2e/demo`, CI `e2e` job) seeds the demo into a fresh `lms_e2e` BEFORE the worker starts, then every demo role signs in (two-step enforcement on) and
  loads its screens with no console or network error.

## Launch checklist (before the first production college goes live)

Collected from the sections above so nothing is lost; each line points at where the reason is. Tick them in the launch PR. The deployment itself is **`docs/deploy-gcp.md`**
(Terraform in `infra/`, images in `infra/docker`, pipeline `.github/workflows/deploy.yml`); everything deferred, with estimates, is **`docs/post-launch.md`**.
- [ ] The first staging deployment has been done from the runbook, including the storage, ledger and video checks of its section 11 (nothing was applied to a real project yet).
- [ ] Production is deployed only by the manual "Deploy" run; where the GitHub plan allows it, the `production` environment also has required reviewers.
- [ ] **At least THREE platform admins exist** (two is the minimum for an erasure approval; `docs/deploy-gcp.md` section 10, locally `pnpm admin:create`). Account erasure needs a DIFFERENT platform admin to approve (step 14b-1 part 4), and the two-factor reset (step 14c part 2) needs a filer and an
  approver who are both not the person being reset. The E2E suite uses `root@` and `root2@e2e.test` for the erasure case.
- [ ] `MFA_ENCRYPTION_KEYS` in Secret Manager with a sealed offline copy apart from the database backups; the platform administrators have read `docs/mfa-runbook.md` (step 14c).
- [ ] `TRUST_PROXY_HOPS` (2, set by Terraform, reasoning and the proof in `docs/deploy-gcp.md` section 11) verified on the real deployment, and the per-address sign-in limit raised for colleges behind one address (`docs/system-design-review.md`).
- [ ] Malware scanning of uploaded files is built (assignment files first); see TODO.
- [ ] `SUPPRESSION_HASH_KEYS` and `SIGNING_KEYS` are in Secret Manager, every version kept, with a sealed offline copy apart from the database backups; the erasure-ledger bucket is separate
  from the backups, versioned and retention-locked (`docs/production-config.md`).
- [ ] A restore drill has been run against the production-shaped setup and the erasure ledger re-applied after it (`docs/deploy-gcp.md` section 14, `docs/backup-and-restore.md`).
- [ ] Counsel has answered `docs/legal-questions.md` (privacy notice, consent, under-18 learners, data fiduciary); a college with learners under 18 does not go live before that.
- [ ] `bash infra/smoke.sh` passes on production (CSP, no-cache for `/sw.js` and `/sw-control.json`, unsigned video 403); `SIGNING_LEGACY_TOKENS` decided (a fresh deployment has no old tokens: set `off`).

## CI runner

Every CI job is pinned to `runs-on: ubuntu-24.04`, never `ubuntu-latest`: the OS must change only when we decide. **Moving to
Ubuntu 26 is a deliberate upgrade, done in one change**: re-check the pinned ffmpeg build (`.github/scripts/install-ffmpeg.sh`:
it is a static build, but the video tests and the E2E transcode must still pass), Playwright's browsers and system packages
(`playwright install --with-deps chromium`, H.264 playback in the video E2E spec), and Lighthouse (its scores and the Chrome
flags in `frontend/scripts/lighthouse.mjs`); then the PostgreSQL 17 service container, the gitleaks install and `pnpm bundle:check`.
Run the manual `flakiness` workflow (`gh workflow run CI`) on the new image before merging.

## Deployment (`infra/`, `docs/deploy-gcp.md`)

Images (`infra/docker`: one backend Dockerfile with `api` / `worker` / `migrate` targets, one web image), Terraform (`infra/terraform`, asia-south1, one project per environment; **never apply it for the owner**),
`infra/deploy.sh` (migrations first, then worker, API, web; `MIGRATE=false` = rollback) and `infra/smoke.sh`. Production deploys only by a manual workflow run. A new secret or env variable: `docs/production-config.md`, `iam.tf` (`all_secrets`) /
`run.tf`, and the runbook's secret table. A new client-side route prefix or CDN path: `loadbalancer.tf`. Docker is not on the dev machine: the CI job `containers` is what builds and starts the images. The release build commands are `infra/build-images.sh`; `gh workflow run deploy.yml -f target=staging -f commit=<id> -f dry_run=true` tries them without a cloud account. The CI job `workflows` runs actionlint and shellcheck.

## Secrets

- Never commit credentials. `.env` / `.env.*` are git-ignored; `.env.example` holds placeholders only.
- **Scanning**: gitleaks with `.gitleaks.toml` (default rules + database URLs with a password). Pre-commit hook in
  `.githooks/` (enabled by `pnpm install` via `core.hooksPath`; needs the gitleaks binary), CI job `secrets` scans the full
  history, `pnpm secrets:scan` does it locally. Allowlist entries need a comment saying why the value is dead or fake.

## Database migration discipline

- **Forward-only.** Never edit an applied migration (the checksum check fails); fix with a new migration. **A migration that exists in ANY commit
  is never edited, applied or not: always add a new one** (`CREATE OR REPLACE FUNCTION`; DROP + CREATE when the return type changes, then grant again).
- **Expand -> migrate -> contract** for breaking changes: add the new column/table (nullable or defaulted), backfill, switch
  the code, and only in a LATER migration drop the old one. Never rename or drop in the same release that stops using it.
- Every migration must run cleanly on an **empty DB** (CI) and on the **existing dev DB**.
- Every new table: `tenant_id` + RLS enabled and forced (if tenant-owned), `lms_app` grants limited to what is needed
  (no grant at all for tables only reachable via definer functions), indexes leading with `tenant_id`, the module's
  `<module>.model.ts` updated, and the schema-drift / policy-audit / isolation test lists updated.

## Database rules

- **Migrations only.** Never edit tables / policies / roles by hand in pgAdmin or psql (except throwaway experiments in
  a scratch schema that you drop).
- Every schema change = a new numbered file in `backend/migrations/` (never edit an applied one; the
  runner stores `filename + checksum` in `lms.schema_migrations` and fails on a changed checksum).
  Runner: advisory lock (no concurrent runs), one transaction per file.
- After a migration, update the module's `<module>.model.ts`; `schema-drift.test.ts` compares tables, columns,
  types and nullability against the live DB.
- `lms_app` password: migration creates the role without one; `pnpm db:migrate` runs `ALTER ROLE` from
  `LMS_APP_PASSWORD` only when it changed (fingerprint in `lms.role_password_state`; the role is CLUSTER-wide, so one
  password serves every database on the server). It must equal the password in `DATABASE_APP_URL`. Never log or commit it.
- Pool size: `DB_POOL_MAX`, default **5 in development/test, 10 in production**. Local PostgreSQL allows 100 connections
  and every test worker holds a few; Cloud Run scales horizontally, so size = (per-instance) × (max instances) < Cloud SQL max.
- TLS: `DB_SSL=off|no-verify|verify-full` (+ `DB_SSL_CA` path). **`off` only for a database on localhost / 127.0.0.1 and
  never when NODE_ENV=production** (every database URL the process reads is checked; messages never echo the host).
  `no-verify` only in development/test (warns at startup). Production needs `verify-full` + `DB_SSL_CA`.

## Testing rules

- **Always write and run tests yourself. Never hand manual testing (Postman/browser) to the user.**
- Vitest has three projects (`backend/vitest.config.ts`): `unit` (`*.unit.test.ts`, fakes, no DB), `db` (everything
  else, a real PostgreSQL, run **in parallel**: N = CPU cores - 1 workers, `TEST_DB_WORKERS` overrides, one database per
  worker `<TEST base name>_<VITEST_POOL_ID>`, created + migrated once per run by `test/global-setup.ts` and reused) and
  `serial` (files that must run alone, listed with their reason in `SERIAL_FILES`: migration runner / ALTER ROLE,
  SIGTERM process test, wall-clock jobs and worker tests, the 10,000-row import). `pnpm test` runs unit+db in parallel,
  then serial with one worker. Profiles: local (10 s per test) and `REMOTE_DB=1` / `pnpm --filter @lms/backend test:remote`
  (a slow remote database: 120 s per test, ONE worker on the single given database, no CREATE DATABASE).
- Tests in the parallel project must not assume wall-clock gaps between statements (a fast local database finishes
  neighbouring tests within the same second): scope time-window assertions to the data the test created.
- **Time-dependent tests (rules; CI failed at 00:08 IST, 3 times, for want of them).** The product's day is the COLLEGE-LOCAL day (`lms.local_day(ts, zone)`, default Asia/Kolkata, local midnight = 18:30 UTC), never the database session's
  date, and the CI clock / session zone is UTC. A test that is right at 12:00 UTC and wrong at 19:00 UTC is a bug of the test.
  1. **Never derive a day / month / weekday from the clock the code under test does not use**: no `now()::date`, `current_date`, `(now() - 'N days'::interval)::date`, `new Date().toISOString().slice(0, 10 | 7)`, `.getDate()` / `.getDay()` /
     `.setHours()` / `toLocale*String` in a test. Write a day with `lms.local_day(now(), '<college zone>') - N`, a month from `Intl.DateTimeFormat(..., { timeZone })`. `test/date-hygiene.unit.test.ts` fails on these; a line that is
     right for a stated reason carries `// date-ok: <why>` (wide margins such as +-30 days, a UTC round trip of a `YYYY-MM-DD` string).
  2. **Prefer explicit instants.** Every day-logic function takes one (`p_now`, `p_ts`, `p_at`): pass `'2026-11-18T18:29:00Z'` / `'...18:31:00Z'`, do not read the clock. `test/local-day.boundary.test.ts` is the model (boundary, month end, 31 Dec,
     29 Feb 2028, Sunday -> Monday; deadlines, rollups, streaks, digests, quiet hours). A new function that buckets by day adds a case THERE.
  3. **Test data and the code under test use ONE day definition.** A rollup / digest / streak test builds its rows with the same zone the product applies (the `TZ` constant of `analytics.rollup.test.ts`).
  4. **Check under shifted session zones**: `PGOPTIONS="-c timezone=<zone>"` is honoured by every test connection. Two zones are enough to expose a "session date != college date" bug at ANY time of day: `Pacific/Pago_Pago` (UTC-11, date
     behind IST's 00:00-10:00 and 18:30-24:00 UTC) and `Pacific/Kiritimati` (UTC+14, ahead of IST's from 10:00 to 18:30 UTC); CI runs the date-sensitive subset under both and UTC (`pnpm --filter @lms/backend run test:dates`).
  5. **Wall-clock mocks cannot reach PostgreSQL** (`vi.useFakeTimers` moves JS only; there is no libfaketime on the dev machine): time the database sees is either `now()` (do not assert on it) or a parameter (pass it).
- API tests use Fastify `inject()` against the REAL test database. No DB mocks outside `*.unit.test.ts`.
- `resetLms()` (backend/test/support.ts) TRUNCATEs schema `lms` (except `schema_migrations` and `role_password_state`)
  via the owner connection before each DB test file, in the worker's own database. Guard (`test/guards.ts`, re-checked by
  every test entry point): tests refuse to run unless `TEST_DATABASE_URL`/`TEST_DATABASE_APP_URL` exist, name the same
  database, a safe lowercase name that is not a system database, and **never a database NAME equal to the dev database
  (base name or derived worker name), on any host**; the same project / project ref as the dev URLs is refused too;
  production is refused. Never run destructive resets against the dev database.
- **Verification policy.** While working on a step: run the AFFECTED tests only. At the END of a step: ONE full local
  run (`pnpm test`) plus CI. The "three full runs" flakiness check lives in CI (nightly job `flakiness` runs the suite 3 times)
  and in tests that have ever failed intermittently (run those repeatedly when you touch the code they cover).
- The app's readiness timeout stays short (2s default).
- `backend/test/query-budget.test.ts` enforces the round-trip budgets (see above).
- **Frontend tests** (`frontend/test`): Vitest + Testing Library + MSW with handlers typed from the contracts (`test/server.ts`);
  a typed fixture changes when a contract changes, so drift breaks the build. **E2E** (`pnpm e2e`): Playwright against the real
  API, worker and PostgreSQL in the dedicated database `lms_e2e` (guard: `backend/test/e2e-database.ts`, same refusals as the
  test databases; migrated, truncated and seeded before every run), `MAILER=file` for emailed links, axe (fails on serious or
  critical violations) on every main screen in light, dark and at 360 px. It is serial and takes about 1-2 minutes locally.
- Required coverage that must stay green: health, error shape/no leaks, tenant isolation, role model, env validation,
  SSL policy, migration runner, schema drift, policy audit, layering (`pnpm lint`).
- Graceful-shutdown signal test runs on Linux/macOS only (Windows cannot deliver SIGTERM to Node).

## Round-trip budget (every statement sent to Postgres is a network round trip)

Cloud SQL in the same region answers in ~1 ms; from a laptop to the remote dev DB each statement costs ~200 ms, and
every extra statement also holds a pooled connection longer. So round trips are budgeted like memory:
- **Every new endpoint gets a query-budget test** in `backend/test/query-budget.test.ts` (it counts every statement,
  including BEGIN / `set_config` / COMMIT and the deferred background work the request triggers, via the `onStatement`
  hook in `db/connection.ts`). **Adding a round trip to an existing hot path needs a reason in the PR and a budget change.**
- Current budgets (steady state: slug cache warm, pool warm): `/health/ready` 1; any authenticated request pays **1**
  for the session lookup (`/auth/me` total 1, budget 2); `POST /auth/login` 2 (budget 4); `POST /auth/logout` 2
  (budget 3); an authenticated tenant read = 1 lookup + one `withTenant` transaction (3) = 4.
  Step 4: `GET /members`, `GET /members/:id`, `GET /audit` 4 (the page is ONE query, user joined); every member mutation
  (role, suspend, reactivate, delete, resend-invite) 4 = lookup + BEGIN + one fused statement + COMMIT; platform reads /
  rename / suspend / reactivate 2 (lookup + one definer call); `POST /platform/tenants` and `admin-invite` 3;
  `GET /platform/tenants/:id/members` 6 (two audit writes + the read).
  Step 5b: public `GET /tenant/info` 3 (no session; one `withTenant` read), `PATCH /tenant/branding` 4 (one fused statement incl. audit).
  Step 6: every courses / offerings / participants / content endpoint 4 (the learner outline of 20 x 15 included: ONE statement);
  `POST /files/:id/confirm` 7 (two short transactions around the storage read: documented exception); the local storage PUT 1.
  Step 7: every video endpoint 4 (create, read, offset, chunk, complete, delete, captions, the playback session; the outline with
  a video item is still ONE statement); a playback FILE request costs 0 after the first of its session (cache), the first costs 1.
  Step 8: heartbeat / viewed / complete / undo **2** (session lookup + one definer call); every progress read (`/progress`, `/me/progress`,
  class page, learner drilldown) 4; the CSV export costs one transaction per page of 100 learners.
  Step 9: every learner exam call (start, read, autosave, submit, my page, result) **2** (session lookup + one definer call); every
  question-bank, builder, grading, regrade, release, analysis and accommodation call 4 (a new question VERSION 5: it reads the kept
  option ids and writes in one transaction); the worker's sweeper closes a batch of 200 attempts in 1 statement.
  Step 10: learner calls (assignment page, upload request, hand-in, file link) **2**; the confirm of an upload **8** (gate + two short
  transactions around the storage read); every rubric, builder, extension, grading (queue, summary, learner, grade, waiver, release, file)
  and ZIP-manifest call 4 (the first open of the queue also makes the keys: 6, once); the ZIP streams its bytes after the manifest transaction.
  Step 12: the learner dashboard **2**; every staff dashboard / at-risk / report / settings read and each export (first page) 4; `PATCH /analytics/settings` 6 (lock, read,
  merge, write: a rare admin action; the lock is its own statement because the read must be a NEW snapshot, step 14a sweep); platform usage 2; the heartbeat is still **2** (the watch log is written inside the same definer call); the FIRST request of a
  local day adds ONE background statement (`activity_touch`), every later one none.
  Step 13: the bell **2**; notification list / mark read / preferences 4; college notification settings 4 (PATCH 5); suppressions and the platform inbox 2; the public
  unsubscribe calls and the provider webhook 1; creating / resending an invite adds NO round trip (the audit row queues the email); sending happens in the worker.
  Step 5: academics reads 4, every academic change 4 (one fused statement), profile read / upsert / section moves 4,
  `GET /members` with profile filters 4, `GET /imports*` 4 (`/rows` and `/errors.csv` 5: the import and its page share a
  transaction), confirm / cancel 4, `POST /imports` = 7 + 1 per 1,000 rows staged (10,000 rows: 16 statements). The worker
  costs ~4 round trips per 500-row batch.
- How the budget is met: `withTenant` / `withUser` send `BEGIN; SELECT set_config(...)` as ONE simple-query message (then
  the work, then COMMIT = 2 round trips of overhead; context values are inlined only after the UUID check, never user
  text). Anything that is a single statement runs through `db.withoutTenant` (autocommit, no transaction at all). Flows
  that used to be 4-8 sequential statements are one SECURITY DEFINER call (`auth_login_begin`, `auth_login_complete`,
  `auth_login_failed`, `auth_logout`, `auth_reset_password`, `auth_change_password`); fold work into one statement when the
  logic stays clear, never at the price of authorisation checks.
- No request may run sequential queries that could be one statement (joins/CTEs instead of query-per-row; no N+1).

## Performance rules

- Response schemas on every route. No unbounded queries — always paginate (keyset, `core/pagination.ts`).
- No N+1. Select only needed columns. Every hot-path query backed by an index.
- Never block the event loop (no sync fs/crypto in request paths). Stream large payloads.
- **Set-based SQL must not depend on the planner's estimates.** A new tenant (or a table just bulk-loaded) has no
  statistics, so the planner believes every table has ~1 row and picks nested loops that are quadratic (measured: a dry
  run of 3 rows in a college with 10,000 members took 287 s; the 10,000-row import 25-60 s instead of 8 s). Write the
  statement so every plan is linear: join updates by `ctid` / primary-key arrays for exactly the batch's rows, look rows up
  by a unique key per row (scalar subquery / `LATERAL ... OFFSET 0`), compare two sets with window functions over their
  UNION (sort based, no join to misjudge). Row-level security keeps `= ANY(array)` out of index conditions. Check with
  `IMPORT_PROFILE=1 pnpm --filter @lms/backend exec vitest run --project serial test/imports.scale.test.ts -t 10,000-row`
  (per-statement timings of the worker connection and `EXPLAIN (ANALYZE, BUFFERS)` of the batch statements; run it ALONE).
- No micro-optimizations that hurt readability without a benchmark proving the gain. Measure, then optimize.

## Conventions

- Biome for lint+format (`pnpm lint`, `pnpm lint:fix`); `noFloatingPromises` is an **error**. Single quotes, 2 spaces, 100 cols.
- TypeScript strict + `noUncheckedIndexedAccess`. **TypeScript is pinned to 6.0.x** because dependency-cruiser does
  not support TS 7 yet; bump when it does.
- Backend code is bundled with tsup (`dist/server.js`, `dist/worker.js`); frontend with Vite.
- Errors: throw `AppError` subclasses (`core/errors.ts`, `<module>.errors.ts`) for expected failures; everything
  else becomes `internal_error` (details only in logs). Error body: `{ error: { code, message, requestId, details? } }`.
- Logs are pino JSON with `request_id`; call `bindTenantToLog(request, tenantId)` once the tenant is known.
  Sensitive keys are redacted; query strings and bodies are never logged.
- New routes: TypeBox request + response schemas (including `ErrorResponseSchema` for error statuses), tags for OpenAPI.
  Health probes opt out of rate limiting with `config: { rateLimit: false }`.
- Env: validated at startup (`parseApiEnv`, `parseWorkerEnv`, `parseMigrateEnv`); messages never echo values.

## Commands

```
pnpm install
pnpm dev                 backend API :3000 + frontend :5173 + the WORKER in parallel (email is sent by the worker: an invite / reset needs it)
pnpm dev:no-worker       API + frontend only    | pnpm dev:worker   the worker alone (tsx watch)
pnpm build               backend (tsup) then frontend (tsc + vite)
pnpm lint                Biome + dependency-cruiser (layering rules)   | lint:fix | lint:deps | format
pnpm typecheck           pnpm test        (backend: unit + db in parallel, then the serial files; then frontend; needs .env TEST_ vars)
pnpm db:local:setup     once: roles anon/authenticated + the dev database on local PostgreSQL (refuses non-localhost)
pnpm db:migrate          pnpm db:seed     (dev DB, owner connection)
pnpm admin:create --email x@y.z   first platform admin (hidden password prompt or ADMIN_PASSWORD)
pnpm demo:seed | demo:reset | demo:video <file> --course CS201 --item "<title>"   the client demo college (docs/demo-walkthrough.md)
pnpm db:dev:clean --yes --project-ref <ref>   dev DB only: remove bench tenants + auth noise (guarded)
pnpm loadtest:test | loadtest:smoke | loadtest:local -- --scale 0.1 --time-scale 0.1 | loadtest:seed | loadtest:run   load-test harness (docs/load-testing.md)
pnpm db:backup --out <dir> | db:restore --backup <dir> [--finish] | db:verify-restore | db:verify-roles [--fix] | db:restore-drill   backups (docs/backup-and-restore.md)
pnpm start               built API (sets UV_THREADPOOL_SIZE=8)    | pnpm dev:worker
pnpm bench               autocannon on /health/live and /health/ready (docs/benchmarks.md)
pnpm docs:permissions    regenerate docs/permissions.md (--check = fail if stale; CI runs it)
pnpm --filter @lms/backend run bench:members   GET /members incl. the section filter (throwaway tenant, self-cleaning)
pnpm --filter @lms/backend run bench:courses   learner outline, my courses, one student moving section at 10,000 students / 200 offerings
pnpm --filter @lms/backend run bench:search    EXPLAIN experiment for member search, throwaway schema, self-cleaning
pnpm --filter @lms/backend run bench:progress  heartbeat throughput, class view 500 x 100, aggregation vs counters (throwaway college, no statistics)
pnpm --filter @lms/backend run bench:assessments  1,500 learners start / autosave / submit / auto-submit one exam, grading time (throwaway college)
pnpm --filter @lms/backend run bench:assignments  1,500 learners in the deadline burst (2 MB PDFs, text, 3 files), grading queue for 500, ZIP of 500 (peak memory)
pnpm --filter @lms/backend run bench:gradebook  500 and 1,200 learners x 60 items: compute, grid chunk, lock, one learner (needs DATABASE_URL of a migrated DB)
pnpm --filter @lms/backend run bench:analytics  10,000 students x 200 offerings: rollup refresh (full / incremental, fresh vs ANALYZEd), every dashboard's DB time, activity upsert (scratch DB)
pnpm --filter @lms/backend run bench:notifications  10,000 students x 200 offerings x 60: reminder audience / enqueue, send throughput, unread count, digests (scratch DB, autovacuum off)
pnpm --filter @lms/backend run bench:ratelimit  the shared limiter: store latency memory vs PostgreSQL, the local tier, HTTP with each store (a migrated TEST database)
pnpm mfa:reset --email x@y.z   break glass: remove one account's second factor (owner connection, docs/mfa-runbook.md)
pnpm audit:deps          dependency audit gate (high / critical fail unless an unexpired reviewed exception exists in audit-allowlist.json)
pnpm --filter @lms/backend run bench:question-types  bulk import of 5,000 rows, attempts with the new types (a migrated DB)
pnpm --filter @lms/backend run bench:rewards  XP award, boards, recommendations, program numbers at 5,000 learners / 500,000 ledger rows (scratch DB)
pnpm rewards:rebuild --slug <college>|--all   XP totals, streaks and badges again from the ledger (owner connection)
pnpm --filter @lms/backend run bench:video    transcode speed + GB per viewing hour per rendition + playback-session latency (needs ffmpeg)
pnpm e2e:demo            the demo college in the browser, every role (lms_e2e; E2E_SKIP_BUILD=1 reuses dist)
pnpm e2e                 Playwright E2E (lms_e2e)   | pnpm bundle:check (after build) | pnpm lighthouse | pnpm screenshots
```
Per package: `pnpm --filter @lms/backend run <script>` / `pnpm --filter @lms/frontend run <script>`.
Env: copy `.env.example` → `.env` (git-ignored). Backups `.env.*` are git-ignored too. CI creates `anon` and
`authenticated` roles before migrating, exactly like `pnpm db:local:setup`.

## TODO / known gaps

- **Video (step 7)**: the local and the Google Cloud providers work (the latter against a fake only; see `docs/post-launch.md` section 3); the external-service provider is a
  stub (503). No DRM (a web page cannot prevent screen recording; the watermark is a deterrent). Progress tracking is step 8
  (built). Renditions are fixed for lectures (360/480/720). A re-transcode after the original
  expired needs a re-upload. The session cache is per API instance (revocation can take up to its TTL).

- **Progress (step 8)**: heartbeats over HTTP reach 436 req/s on the 2-core dev laptop (the database function alone 1,309/s); the
  1,000/s target needs a measurement on Cloud SQL. No notifications to "behind" learners, no per-item deadlines, no grades. The
  heartbeat rate limit is the per-instance limiter like every route. A request killed by the page unloading is lost (the next
  heartbeat carries on). `on_view` is recorded by the client's validated call, not proven.

- **Rate limiter (step 14a)**: shared through PostgreSQL (strict tier per request, local tier batched); the Redis / Memorystore store is a stub: build it only if the limiter's statements show up in the Cloud SQL load (ADR 0022). `TRUST_PROXY=true` is required behind the load balancer or every request counts against its address.
- Production TLS: `DB_SSL=verify-full` + `DB_SSL_CA` (Cloud SQL server CA); `off` is refused in production. Terraform connects by the instance's DNS name (shared CA) so the host name verifies.
- Jobs enqueued by the API are picked up by the worker within `JOB_POLL_MAX_INTERVAL_MS` (no LISTEN/NOTIFY yet).
- The invite email of an import uses the college's origin built from `APP_BASE_DOMAIN` (+ `APP_PUBLIC_PORT` in development).
- A phone number is the only numeric-kind import column today; add new numeric columns in `imports.csv.ts` with `kind: 'numeric'`.
- **Malware / virus scanning of uploaded files before they become `ready` is NOT built** (GCS pipeline step: scan, then
  verdict checked in `POST /files/:id/confirm` and `POST .../assignment/files/:id/confirm`). Not needed for the local development driver.
  **Assignment files (learner uploads that an instructor downloads and opens) are the HIGHEST-RISK path: a ZIP in a submission is accepted and
  never opened by the server, the instructor's download is an attachment, programs and scripts are refused by name and content, but nothing
  scans the bytes. Close this before the first production college hands in work.**
- **GCS** (`core/storage/gcs.ts`, `gcs-api.ts`): V4 signed URLs through IAM `signBlob` (no stored key), plain fetch, no SDK; the confirm still reads the bytes (SHA-256).
  The browser talks to `storage.googleapis.com`: bucket CORS (`storage.tf`), the CSP's `storageOrigin` (`nginx-headers.mjs` only; local and E2E keep `'self'`), and no cookie /
  CSRF header on a cross-origin PUT (`shared/api/uploadTarget.ts`). A change of the StorageProvider or ledger behaviour goes into the contract suites (`storage-contract.ts`,
  `erasure-ledger.unit.test.ts`); the real-bucket run is `gcs.real.unit.test.ts` (deploy-gcp.md section 11), NOT yet run. Object deletion after the purge removed the row is best
  effort (a crash in between leaves an orphan object; list-and-compare job later); no lifecycle rule for abandoned uploads.
- Course participants are managed by administrators only; per-membership capability flags (e.g. instructors managing their
  own class list or creating courses) are planned, not built.
- Per-membership capability flag (e.g. `can_create_courses`) if faculty must create courses: planned, not built.
- The tenant slug cache (`TENANT_CACHE_TTL_MS`) is per instance: a newly created or suspended college is seen by other
  instances within the TTL (suspension is enforced immediately for sessions regardless).
- A platform admin cannot sign in on a tenant host; the only cross-tenant access is the audited member view.
- Production gateway: `/api/*` -> API service, everything else -> SPA, no rewrite (README "Production routing"); logos for the
  college branding come with file storage.
- Email (step 13): the send-rate token bucket is per worker process (the provider sees N workers x `EMAIL_RATE_PER_SECOND`); no new-login alerts; no per-learner quiet hours; no push / SMS; no shared
  (Redis) limiter; a plain SMTP relay has no bounce feed of its own (the provider behind it posts to its adapter, or an admin handles it by hand); the provider-accepted-then-crash window is narrowed by a
  deterministic Message-ID, not closed; no SES / ZeptoMail webhook adapter yet; the auth rate limits are per instance.
- Re-run the full suite on Node 24 (local machine was on 22).
- Upgrade TypeScript to 7.x once dependency-cruiser supports it.
- **Assessments (step 9)**: no proctoring (the integrity log is information, not proof); no per-question time limits; the question bank is
  per course (no sharing across courses); copying an offering now brings the settings (dates moved) and, within the same course, the
  questions (Step 10); no gradebook (step 11 reads `assessmentsService.finalScores()`); no notification when results are released; an offline
  reload needs the page assets in the browser cache (no service worker); the exam endpoints' rate limit is per instance (a college lab
  shares one address: 120,000 saves/min); grading-queue "by student" is the script dialog of an attempt.
- **Assignments (step 10)**: no malware scanning (above); one late policy per assignment (no per-learner policies, only extensions); no group
  submissions, peer review or plagiarism check; no notification when a grade is released; a grade has no history beyond the audit log;
  the copy moves ALL dates by one shift (no per-item overrides); the confirm of an upload re-reads the bytes (object metadata on GCS);
  the 60 s squeeze of the deadline burst answers 503 `busy` to some calls: the SPA retries them by itself and the deadline counts from the
  arrival (step 10b, above), a receipt is bound to the payload (step 10c); blind grading cannot scrub a name a learner typed INSIDE their work.
- **Gradebook (step 11)**: the calculation of a whole class takes ~0.44 s per 500 learners x 60 items and 1.1 s for 1,200 (one learner: 13 ms, any class
  size; the 300 / 800 ms targets of step 11b are NOT met: ~13 us a cell is left in single passes, the next step would be stored per-learner results;
  ADR 0019 and benchmarks.md say where the time goes); no notification when a gradebook is submitted, returned or approved, nor when a final is published; no
  GPA / credits / cross-course transcript; copying an offering does not copy the gradebook; one `out_of` and one rounding per gradebook; the
  grid shows no history of a mark (the table exists: `manual_mark_history`); the Lighthouse performance of the grid page and of the grading view is measured with the DESKTOP preset (instructors use laptops; grid 98,
  mobile 88-89; grading view 84-91 on mobile, which made CI flap): the only pages with a different preset (documented in `lighthouse.mjs` and ADR 0019); the budget of 90 stays.
- **Analytics (step 12)**: the full refresh of a brand-new college takes ~77 s (50,000 enrolments) and a scattered incremental run costs ~35-45 ms per offering touched
  (two whole-offering score functions: skipping them for runs that touch few learners is the next step); no notification to flagged learners (and by design none to the
  learner about being flagged); the at-risk "behind" rule uses the offering's days setting (no college override); a usage correction (revision n+1) has a table but no
  endpoint; the platform usage page is axe-tested in E2E but not in Lighthouse (the script signs in on tenant hosts only); org-day rollups keep the group a member had when
  the day was rolled up; video GB is an ESTIMATE (assumed rendition mix; ADR 0020 lists the accuracy limits); "Needs attention" (course health) is admin-only, behind the college setting `showCourseHealth` (default ON, audited), lists
  offerings with a reason (no new content in N weeks / grading backlog older than D days), never people; the first-of-day activity cache is per instance.
- **TODO (step 12 follow-ups)**: (1) the usage-correction endpoint: `usage_snapshots` already supports revision n+1 with a reason, but nothing writes one (platform admin
  only, audited, never an UPDATE); (2) a Lighthouse run for the platform usage page: `scripts/lighthouse.mjs` signs in on tenant hosts only, so it needs an admin-host session;
  today it is covered by axe in the E2E suite only; (3) NEXT OPTIMIZATION TARGET: the incremental rollup refresh costs ~40 ms per TOUCHED offering (two whole-offering score
  functions plus planning), 1 % of learners scattered over 200 offerings = ~7-9 s (docs/benchmarks.md, Step 12): skip the per-offering fixed work when a run touches few learners.
- **Open after step 11c** (owner decisions, none started): stored per-learner gradebook results (the way to the 300 / 800 ms class targets); notifications
  (behind learners, released grades, gradebook submitted / returned / approved); GPA / credits / transcript across courses; copying a gradebook with an
  offering; a mark history view in the grid; malware scanning of assignment files (before the first production college); the shared rate limiter.
- **GCP database flags**: done in `infra/terraform/database.tf` (`jit=off`, `timezone=UTC`).
- **GCP (step 14a additions)**: DONE in `infra/`: the SPA's security headers (nginx image, generated from `contracts/csp.ts`; checked by `infra/smoke.sh`), Secret Manager entries. OPEN (`docs/post-launch.md`): Managed Prometheus, the alerts of `docs/slo.md`, Cloud Trace, osv-scanner, the Redis limiter only if measured, the password policy decisions of `docs/asvs.md`.
- **GCP, service worker**: DONE: the web image sends no-cache for `/sw.js` and `/sw-control.json` and releases build with `VITE_SERVICE_WORKER=off`. OPEN: try it in staging first (`docs/deploy-gcp.md` section 11).
- **GCP, data protection** (the bucket with versioning and a retention policy, write-only for the worker, a separate reader identity: DONE in `infra/terraform`; and the `gcs` ledger driver; the retention LOCK is open; owner's requirements, step 14b-1): the **erasure ledger bucket must be separate from the database backups** (its own bucket, ideally its own project) with **object versioning** and a
  **retention lock**, write-only for the application (`objectCreator`), read by a separate identity for `pnpm privacy:reapply-erasures`; **`SUPPRESSION_HASH_KEYS` must be backed up** (every version in Secret Manager plus a
  sealed offline copy apart from the database backups): the hash is one-way, so a lost key makes the suppressions hashed under it unmatchable for good (an erased person's bounced address could be mailed again). Details:
  `docs/production-config.md`.
- **Open after the deployment task** (all with estimates in `docs/post-launch.md`): the client's choice of e-mail provider (SMTP is configured by Terraform; the SendGrid webhook is built, SES / ZeptoMail adapters are one file each); malware scanning; monitoring; the nightly logical backup job; the full-scale load test; re-measure heartbeat throughput on Cloud SQL (target 1,000/s; 436/s over HTTP on the dev laptop).

## Current state / handoff (read after the sections above)

Only what is NOT already in the sections above, the ADRs (`docs/adr/`), `docs/benchmarks.md` or the code.
- **Step 14a verification (2026-11-18, on the uncommitted working tree, after the 12-character password and COOP / Lighthouse changes)**: Biome and dependency-cruiser clean
  (the one Biome complaint is the FORMAT of the owner's untracked `docs/step-14b-notes.md`, deliberately not edited: run `biome format --write` on it when 14b starts), typecheck, frontend 337 tests,
  build, `bundle:check`, FULL E2E 77 passed in one pass (8 min), Lighthouse mobile median of 3 (`SERVE_OMIT_COOP=1`; every page perf 91-96, a11y 100; desktop pages 99-100; budgets met), `docs:permissions --check`.
  Found and fixed: (1) two E2E specs (11 blind-grading ZIP, 14 unsubscribe) called `page.request` with `<college>.localhost`, which Node resolves through the OS and some networks answer NXDOMAIN
  (`getaddrinfo ENOTFOUND`; Chrome resolves `*.localhost` itself, so only these calls failed): they now use `apiOfPage(page, slug)` in `e2e/support.ts` (127.0.0.1 + Host header + the page's cookies, like `apiAs`).
  **Never call `page.request` / `request` with a `*.localhost` URL in E2E.** (2) `.gitleaks.toml` allows the three fake password sentinels of `backend/test/log-hygiene.test.ts` (path AND exact value).
  Secrets: `pnpm secrets:scan` runs `gitleaks git` = COMMITTED history only; a working-tree check is `gitleaks dir . --config .gitleaks.toml` (it also walks git-ignored files: the only hits left are in `.env*` and `.mail/`).
  **Audit (`pnpm audit:deps`)**: `pnpm audit` MUST be run with `--registry https://registry.npmjs.org` (the project's npmmirror has no audit endpoint; `scripts/audit.mjs` does it). `audit-allowlist.json` holds NO exception
  (the picomatch one of 2026-11 became stale and was removed with its pinning test on 2026-12-03). `docs/step-14b-notes.md` was formatted with Biome (it failed `pnpm lint` before). The backend suite was not re-run in this pass (no dependency changed; only an audit unit test was added).
- **First CI run (2026-11-18) found: JIT.** The Linux CI database (`postgres:17`, LLVM JIT built in) made every gradebook function that disables a plan node (`enable_nestloop` / `enable_seqscan` = off) crawl: a disabled node is charged
  `disable_cost` (1e10), so each inner statement is "expensive" and gets JIT-compiled per call (gradebook tests 3-10+ s instead of ms, ~20 timeouts, the E2E approval page stuck on "Checking the gradebook"). The dev machine's PostgreSQL has
  `pg_jit_available() = false`, so NOTHING shows locally. Fix: migration 0056 (`jit = off` on `gradebook_compute / _grid / _marks_save / _review / _review_action`, as 0049 did for analytics) and `test/function-jit.test.ts`
  (every `lms` function with an `enable_*=off` setting must also have `jit=off`: **a new function with a planner switch needs `SET jit = off` in the same migration**). The same failures were already in the CI runs before 14a. The Linux-only
  resilience tests (worker kill, Postgres fault proxy, shutdown) are skipped on Windows and had not run in CI when this was written (the parallel project failed first): check them in the next run.
- **Second CI finding (flakiness job, 2026-11-18): an invite was NOT atomic.** `createInvite` wrote the membership and its audit row in two transactions; the Postgres-restart test (`resilience.postgres.test.ts`) caught a pending member with
  no audit row (so no queued invite email either) when the connection died in between (1 run in 2 on CI, never locally). Now `membershipsService.invite(tenantId, input, within?)` runs `auditService.recordIn(tx, ...)` in the SAME
  transaction (`recordIn` = an audit row in a transaction the caller holds); `test/invite.atomic.test.ts` is the deterministic test. **Rule: a change and its audit row are one transaction (`recordIn`, `auditInsertFrom` or a definer
  function), never `record` after the change.** FIXED for acceptInvite, unlockMember and the reset request (migration 0059, see "Sweep of both classes" below).
- **Third CI finding (flakiness job, a TEST flaw, not the API):** `resilience.postgres.test.ts` chose each request's kind (read / write / readiness) from ONE counter shared by all workers; when the workers ran in step each locked onto a single
  kind and some runs probed readiness zero times during the outage (about 1 run in 4, also locally). Each worker now has its own counter and the test asserts the probes happened. **A load generator in a resilience test must guarantee its mix per worker,
  never derive it from shared mutable state.**
- **Fourth CI finding (flakiness job, a REAL race): `assessment_start` told a learner "no attempts left" when two starts overlapped.** It read in three steps with separate snapshots (active attempt? -> none; the other start commits; used attempts? -> 1 of 1) and
  never reached its "resume" branch (about 1 run in 3 on CI, never in 700+ local tries: the window is microseconds). Migration 0057 re-checks for an in-progress attempt before answering `no_attempts_left`; `test/assessments.test.ts` widens the window with a
  `pg_sleep` copy of the live function (deterministic; it failed before the fix). **Rule: a definer function that decides from two reads must not assume nothing commits between them; re-read, or lock, or let the INSERT's conflict decide.**
  The other "start / begin" functions were audited in the sweep below (assignment_upload_begin fixed; attempt_save / attempt_submit / assignment_submit were already safe).
- **Fifth CI finding (push run at 00:08 IST = 18:38 UTC, a TEST-DATA flaw that depends on the TIME OF DAY):** `analytics.rollup.test.ts` inserted source rows dated `(now() - N days)::date` = the database SESSION's date (UTC on CI), while the product buckets by the
  COLLEGE-LOCAL day (`lms.local_day(now(), 'Asia/Kolkata')`) and the rollup window starts at `local_day(last run) - 1`. From 18:30 to 24:00 UTC the IST date is one ahead, so rows "one day old" in UTC fell outside the window (all three seeds failed); every earlier
  run was before 18:30 UTC. The inserts now use `lms.local_day`. Reproduce / check any date-sensitive test with `PGOPTIONS="-c timezone=UTC"` (and another zone) while the clock is in the 18:30-24:00 UTC window, or by a zone far from IST.
  **Rule: test data about days is written with the same day definition as the code under test (the college zone), never `now()::date` / `current_date`.**
- **Time sweep (2026-11-18/19, 19:48-20:30 UTC, local machine):** the whole `unit` + `db` suite under the session zones UTC, Asia/Kolkata, America/Los_Angeles, Pacific/Kiritimati and Pacific/Pago_Pago (`PGOPTIONS="-c timezone=<zone>"`), the serial files under Pago_Pago:
  everything green except ONE failure under Los_Angeles (`content.copy.assignments.test.ts`, an hour off): see OPEN below. A faked system clock is NOT possible here (no libfaketime / WSL / Docker; it would have to reach PostgreSQL's `now()`), so the clock cases
  (18:29 / 18:31 UTC, month end, 31 Dec, 29 Feb 2028, Sunday -> Monday) are covered by EXPLICIT instants in `test/local-day.boundary.test.ts` (23 tests: local day, deadlines / late penalty, quiet hours, daily rollups, streaks and week, daily / weekly digests).
  One more test flaw found by reading: `analytics.api.test.ts` took the usage month from the UTC clock (wrong on the last evening of every month), now `monthInZone`. New: `test/dates.ts`, `test/date-hygiene.unit.test.ts` (static guard), `pnpm --filter @lms/backend run test:dates` (the subset, about 35 s
  per zone), a CI step in `verify` running it under Pago_Pago, Kiritimati and UTC. NOT covered by the sweep: the relation "session date AHEAD of IST's" (only exists 10:00-18:30 UTC; run the sweep or `test:dates` under Kiritimati in that window, CI does it whenever it runs then).
  **DECIDED AND BUILT: copying an offering moves dates by whole CALENDAR days in the COLLEGE's zone** (`tenant_settings` `timezone`, default Asia/Kolkata; `(ts AT TIME ZONE tz + make_interval(days => d)) AT TIME ZONE tz` in `content.repository.ts`), so a 17:00 deadline stays 17:00 local across a DST change; and migration 0058 pins `ALTER ROLE lms_app SET timezone = 'UTC'` and `SET jit = off` (`test/app-role-defaults.test.ts` reads both from a fresh connection). `content.copy.assignments.test.ts` has the America/New_York DST case and passes under every session zone.
- **Sweep of both classes (2026-11-20, migration 0059).** Full reasoning per function is in the migration's header; the rules:
  - **Class A (change and audit row in two transactions)**: the root cause was an API that made it easy, `auditService.record` / `recordPlatform` (their own transaction). They are REMOVED. A service writes an audit row only through `auditService.recordIn(tx, ...)` (a
    transaction it holds), a fused statement (`auditId` + `auditInsertFrom`, the repositories) or a definer function that carries the insert. Fixed: accept invite (`auth_accept_invite_audited`), unlock (`auth_unlock_user`, tenant or admin host), reset request
    (`auth_password_reset_requested`: queued mail + audit row in one statement). Everything else audited (login, logout, password change / reset, role / status / removal, imports, gradebook workflow via `gb_audit`, platform tenant functions, suppression, unsubscribe,
    branding, settings, copy, regrade / release) was already one statement. Not built, so not swept: the data-protection flows (step 14b). Guards: `test/audit-atomicity.unit.test.ts` (no audit method with its own transaction, no `auditRepo.insert` outside the audit
    module, raw `INSERT INTO ...audit_log` only in the listed files WITH the reason) and `test/audit-atomicity.test.ts` (FAILURE INJECTION: a trigger raises on every audit insert; the change must not survive, for the three fixed flows and for the fused ones).
  - **Class B (check, then act, different snapshots)**: fixed `auth_accept_invite` (the activation now carries `status = 'pending'`: a suspension made meanwhile was undone), `auth_login_complete` (re-reads the lockout under `FOR UPDATE`), `platform_admin_invite` and
    `memberships.invite` (two first invites of one person: upsert loop / `ON CONFLICT DO NOTHING` and look again, never a 500), `assignment_upload_begin` (the per-learner advisory lock of `assignment_submit`: draft cap, "already submitted"), the read-merge-write of the analytics and
    notification settings PATCH (advisory lock, `core/locks.ts`: two admins no longer lose each other's change), rubric edit (retry on `rubric_versions_number_key`: the number is read in a snapshot taken before the row lock wait). Already safe, with the reason:
    `assessment_start` (0057), `attempt_save` / `attempt_submit` (row lock `FOR (NO KEY) UPDATE` on the attempt, one-active partial unique index), `attempts_finalize` (`FOR UPDATE`, status filter), `assignment_submit` (advisory lock + `request_key` + unique version number),
    gradebook submit / return / approve / unlock (`FOR UPDATE` on the gradebook row, audit inside), grade scales / items / categories / marks (row locks, `expected` stale-cell check), `progress_*` (upsert + `FOR UPDATE`), `usage_close_due` (`ON CONFLICT DO NOTHING` + unique),
    `platform_create_tenant` (unique slug, mapped to 409), imports (partial unique `import_jobs_one_running`), last-admin (advisory lock trigger), question versions (`FOR UPDATE` + expected-version check), participants / extensions / accommodations (`ON CONFLICT` upserts),
    academics / courses / profiles / content unique violations (mapped to 409 in each module's `*.errors.ts`), offering copy (access CTE locks the offering), invites tokens (`FOR UPDATE` on the token), job claim (`SKIP LOCKED`), email outbox (unique key per event and recipient),
    rate limiter (one statement). Left alone on purpose: `course_sync_mark` can queue two `courses.sync` jobs in a race (the sync is idempotent and each run deletes what it applied). The login lockout race is CLOSED (step 14a follow-up): a failed login is counted in ONE statement BEFORE the 401 is returned (no background task); parallel guesses that read the account before it was locked and then wait for a hashing slot are dropped without argon2 (per-instance `lockSeen` hint, `PasswordHasher.verify(..., skipIf)`), at most one verification per hashing slot runs while the locking failure is recorded, and the right password never gets a session after the lock (`auth_login_complete` re-reads it under the row lock). No migration. Tests: `test/login.lockout.test.ts`, `auth.login-lockout.unit.test.ts`.
  - **How these races are tested** (`test/races.test.ts`, deterministic, no sleeps in the code under test): a session of the test HOLDS what the code under test needs (an uncommitted row, a row lock, the advisory lock), the code under test is started, the test waits until
    PostgreSQL says it is BLOCKED (`pg_stat_activity.wait_event_type = 'Lock'`; the statement text is cut at 1 kB, so match the wait, not a late word), then the holder commits and the assertions run. Old code: never blocked (`blocked()` throws) or continued on its stale check.
    Every test failed against the old function / service and passes now (verified by reinstalling the old definitions). **A new check-then-act gets a test of this shape; the unique index stays the guarantee, the retry / re-check only turns its error into the right answer.**
  - **Advisory locks are transaction-scoped** (`pg_advisory_xact_lock`); `test/advisory-locks.unit.test.ts` fails on any session-scoped call except the migration runner's (allowlisted with its reason).
  - **Rules for new code**: (1) never write an audit row after the change in a separate call; (2) a definer function that reads, decides, then writes must lock what it decided on (`FOR UPDATE` / advisory lock) or put the condition INTO the write (`UPDATE ... WHERE status = ...`,
    `INSERT ... ON CONFLICT`); (3) a read-merge-write of JSON settings takes the advisory lock first, in its own statement (the read must be a new snapshot).
- **Migrations 0058 and 0059** are applied to the dev database by the agent in step 14a follow-ups; 0059 replaces `auth_accept_invite`, `auth_login_complete`, `platform_admin_invite`, `assignment_upload_begin` (same signatures: grants stay) and adds three `auth_*` functions (listed in `test/auth.functions.test.ts`).
- **Where we are (step 14a built, 14b not)**: step 14a (production hardening) is built and described above; its verification is in the previous bullet. **The next migration is 0100 (0075-0095 are step 15; 0074 the common sign-in, 0073 offering-copy requests, 0060 / 0061 are step 14b-1 part 1, 0062 part 2, 0063-0065 part 3, 0066 / 0067 part 4, 0068 the lock mode of the college erasure, 0069-0072 step 14c; the agent applies none of the newer ones to the dev database: `pnpm db:migrate`).** Passwords: minimum 12 characters for NEW and CHANGED ones (existing 10-11 character passwords still sign in). Step 14b notes: `docs/step-14b-notes.md` (the owner's message about erasure was CUT OFF: ask for the rest before building it). Steps 1-13 are built (13 = notifications and real email, see its section; 12 = dashboards, rollups, at-risk, usage metering). Steps 1-11c are built (1 foundation, 1b module restructure, 2 auth + tenants, 2b budgets + cleanup jobs, 4 permissions
  and member/tenant management, 5 academics + profiles + import + job queue, 5b its frontend, 6 courses + content + files, 6b soft
  removal + PostgreSQL 17, 7 video, 8 learning progress, 9 quizzes and exams, 10 assignments, 10b / 10c deadline fairness under load with
  payload-bound receipts, 11 gradebook, 11b / 11c its performance, the planner-settings matrix and loose ends). Step 8 was verified once in full: backend 1,005 + 65 serial tests, frontend
  205, E2E 41, lint, typecheck, `bundle:check`, Lighthouse, gitleaks. **Latest full verification (end of step 11c): backend 1,500 + 65 serial
  (1 skipped), frontend 303, E2E 60, lint, typecheck, `bundle:check`, Lighthouse (all budgets), gitleaks, `docs:permissions --check`. Step 12 and 13 verification:
  see the step reports. Do not start the next step unasked.**
- **Working agreement** (changed by the owner, 2026-12-07): Claude Code commits and pushes to main itself, after local verification, and watches CI with `gh` until
  every job is green (fixing failures at the root cause: never weaken or skip a test, never widen an allowlist, never lower a budget). It never leaves the owner a commit plan. One or two
  commits per part, each ending with the attribution line the harness gives; never rewrite pushed history; delete helper scripts and benchmark dumps first (`git status` must show only intended files).
- **Verification habit**: affected tests while working, ONE full run at the end of a step (backend `pnpm test`, frontend vitest, `pnpm
  e2e`, `pnpm build` + `pnpm bundle:check`, `pnpm lighthouse`, `pnpm screenshots`, `pnpm secrets:scan`, `pnpm docs:permissions
  --check`). These are CPU heavy: never run two at once. Every new endpoint gets a query-budget test and a matrix row.
- **Settled decisions to keep**: PostgreSQL 17 native on the dev machine (no Docker; CI runs the same major); shared schema + forced RLS;
  forward-only hand-written migrations (a fix to a not-yet-pushed migration is still a NEW migration, e.g. 0027, because it was
  applied to the dev DB); history tables use `ON DELETE RESTRICT` + soft states (item_progress, participants, memberships, archived
  items); CI jobs pinned to `ubuntu-24.04`; ffmpeg is dev/CI only and `VIDEO_PROVIDER=local` is refused in production; dependencies
  pinned exactly and the pnpm minimum release age is never bypassed (pin an older version instead).
- **Planner lesson (cost two bugs in step 8)**: a freshly loaded tenant has no statistics. Measure every new set-based statement
  in that state BEFORE the timing loops (autovacuum can analyze mid-run and hide the problem); aggregate to one row per entity
  before joining, `MATERIALIZED` for run-once steps, unique-key `LATERAL ... OFFSET 0` lookups.
- **Steps 9-11c in one place** (the rules live in their sections above and in ADRs 0017-0019; the numbers in `docs/benchmarks.md`):
  - **9 assessments**: learner exam calls are definer functions (2 round trips); accommodation reasons are private; the integrity log is
    information, not proof. **10 assignments**: submissions are immutable versions; the deadline is the server clock; blind grading is sentinel-tested;
    malware scanning is NOT built (highest-risk TODO). **10b / 10c deadline fairness**: a deadline is judged by ARRIVAL (`core/deadline.ts`,
    `lms.effective_arrival`); a 503 `busy` carries an HMAC `Deadline-Receipt` bound to session, college, resource, operation, arrival AND the
    payload hash (`config.deadline.payload`); a retry gets the receipt's arrival only when the hash matches. A new deadline route needs a
    `payload` function and a changed-payload test; the calls must stay idempotent.
  - **11 gradebook**: ONE calculation `lms.gradebook_compute` in exact fractions with one rounding, checked EXACTLY against a BigInt reference by a
    property test (change the rule -> change `test/gradebook-reference.ts`); learner mode hides unreleased items completely (sentinel test);
    workflow draft -> submitted -> returned | locked with append-only snapshots; self-approval is a college setting, default off, refusal audited.
  - **11b / 11c performance**: one learner 13 ms at any class size (bench FAILS above 1.5x between 500 and 1,200 learners); whole class 0.44 s
    (500 x 60) and 1.1 s (1,200), lock 1.0 s / 2.5 s: the 300 / 800 ms / 2 s targets are NOT met (~13 us a cell in single passes; the next step is
    stored per-learner results, a design decision for the owner). Two read paths (<= 25 learners by unique-key probes, more in bulk), a test compares them.
  - **Planner settings** on `gradebook_compute` (`enable_nestloop`, `enable_seqscan`, `enable_mergejoin` off, `work_mem` 32MB; nestloop also on grid, marks,
    approve, review) are KEPT: measured ON and OFF in three statistics states (no statistics, after ANALYZE, a second college next to one with
    foreign statistics) they were neutral or 5-17 % faster everywhere (ADR 0019, benchmarks Step 11c). Rule for any new function: keep a setting only
    if it helps or is neutral in BOTH the fresh and the analyzed state; reproduce with `GRADEBOOK_BENCH_SETTINGS=off`, `GRADEBOOK_BENCH_STATE=analyzed`,
    `GRADEBOOK_BENCH_KEEP=1`, `GRADEBOOK_BENCH_TIMEOUT_MS` (scratch database only).
  - **Lighthouse desktop exceptions**: only the gradebook grid and the grading view use the desktop preset (instructors use laptops; the grading
    view flapped between 84 and 91 on mobile); every other page is mobile; the budget of 90 stays under both (`frontend/scripts/lighthouse.mjs`).
- **Step 13 migrations**: 0052 (tables, the settings and quiet-hours helpers, `notify_fanout`, the outbox / suppression / webhook / unsubscribe / purge functions), 0053 (the event triggers and
  `notify_scan_tenant`). NOT applied to the dev database by the agent (the same rule as 0039-0051): `pnpm db:migrate` applies them. They were edited while still uncommitted (the benchmark found
  the per-recipient key and the planner shape); once committed they are never edited.
- **Step 12 migrations**: 0043 (time zone helpers, activity, the heartbeat's watch log, change marks, rollup and snapshot tables), 0044 (the refresh functions), 0045 (learner
  dashboard, usage), 0046 (at-risk), 0047 (`as_of`), 0048-0051 (planner fixes found by the benchmark: day aggregation, `jit`, nested loops, `atrisk_flags` inlining).
  NONE is applied to the dev database by the agent (the same rule as 0039-0042): `pnpm db:migrate` applies them all.
- **Migrations of step 9** are 0028 (bank), 0029 (assessments + engine), 0030 (grants, purge), 0031 (helper grants), 0032 (FK of a
  question's current version). **Step 10**: 0033 (rubrics, assignments, submissions, grades, learner functions), 0034 (position grants), 0035 (gate
  verdicts of the file calls), 0036 (helper grants), 0037 (INSERT on `assessments` for the copy); **10b**: 0038 (arrival-based deadlines). All applied to the
  dev DB, so a fix is a NEW migration. **Step 11**: 0039 (tables), 0040 (the calculation), 0041 (workflow and endpoint functions), 0042
  (`gradebook_perf`: the faster functions, DROP + CREATE where the return type became `json`). 0039-0042 are NOT applied to the dev database by the
  agent: `pnpm db:migrate` on a dev database that has none of them applies all four as committed (checked: the dev DB had nothing from 0039 on).
  **A migration that exists in any commit is never edited**, even if never applied anywhere.
- **Known cosmetic issues**: the demo learners (Lighthouse / screenshots / E2E data) have no member profile,
  so the Section column of the class table shows "—"; My courses can show two links to the same course (the resume card and the
  course card), so scripts and tests use `.first()`.
- **E2E and `*.localhost`**: Node resolves `*.localhost` to `::1` on some machines (Node 22 on Windows) and to `127.0.0.1` on others; `scripts/serve.mjs` listens on
  BOTH (a client that connects by name, like Playwright's request context, works either way).
- **Environment quirks** live in the owner's memory file, not here: a heredoc-written script mangles backslashes (use the Write
  tool), a relative path from a nested directory drops files in the repo root, `biome check --write` reformats code so later
  string-replace edits can silently match nothing (re-read first).
