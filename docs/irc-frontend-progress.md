# IRC hardening and frontend: progress

Read this and `CLAUDE.md` to resume. Work in order; after each stage: full verification, commit, push to `main`, CI green, then the next.

## The task (owner, 2026-12-08)

Standing rules: never weaken a test, widen an allowlist, lower a budget or add a Lighthouse / bundle exception; a blocked shell command is
reported (exact command and message), not retried. Frontend rules for stages 2-6: existing design system (blue palette, sparing yellow-orange,
Phosphor only, Plus Jakarta Sans + Inter, left sidebar, logo untouched); every new page its own lazy chunk, entry budget must not grow; no
heavy dependency (justify any here); loading / empty / error / permission-denied states, mobile layout, keyboard, visible focus, labels,
Lighthouse accessibility 100, axe in E2E; key pages in the Lighthouse list at budget 90 with at least 2 points to spare in CI; one request for
item plus data, no waterfalls; existing API client / CSRF / error mapping / idempotency keys; plain error words, no raw ids or stack traces;
`/api` never cached by the service worker, no takeover mid-exam; a missing API = the smallest backend change with a query budget, rate-limit
tier and cross-tenant test, reported; Playwright specs per stage (happy path + main failure) against the real backend; demo seeds extended with
IRC data and still refusing production hosts.

| Stage | Content                                                                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Backend hardening (Part D): composite tenant FKs, read-time active-membership filter, account-erasure test, worker-kill and telemetry tests, `reward.manage`, trainer's class list, flaky E2E specs                                                                          |
| 2     | Learner screens: my programs (locked items with the rule in words), skills profile, XP / streak / badges, leaderboards (opt-in name), placement + recommendations, certificates + public verification page                                                                   |
| 3     | Exam player: listening, speaking (recorder, signed upload, retry, resume, 2-minute grace), writing, matching, ordering, fill-in, numeric, short answer; "Pending review"; keyboard-accessible                                                                                |
| 4     | Trainer screens: manual grading queue (batch / assessment / status, audio, rubric), bulk question import wizard, program analytics for own batches                                                                                                                           |
| 5     | Admin screens: programs, stages, unlock rules, batches, participants, trainers (0083 behaviour in a sentence), skills / tags, badge and XP rules, certificate template / signing status, college analytics + formula-safe export, read-only audio retention / erasure status |
| 6     | Responsive pass 360 / 768 / 1280, screenshots in `docs/ui-review/`, demo walkthrough, three CI Lighthouse runs, one flakiness dispatch, `docs/irc-frontend.md`, audio ADR, CLAUDE.md, irc-backend.md                                                                         |

Final report (short, one table per stage): built and tested / partly / deferred; migrations; every backend change made for the frontend;
decisions made for the owner; not verified; final commit and CI state; every Lighthouse score of the final runs.

## Status

| Stage | Status | Commit  | CI                    |
| ----- | ------ | ------- | --------------------- |
| 1     | done   | 90b4523 | run 47912400830 green |
| 2     | done   | d50ed6f | run 47928062062 green |
| 3     | done   | bd0cc4c | run 47940500406 green |
| 4     | done   | 376a3b9 | run 47950863471 green |
| 5     | done   | 7a9d727 | run 47978246870 green |
| 6     | done   | 72cde88 | runs below green      |

Noticed, not caused by this work: the "Deploy" workflow run 47900009265 (commit dfa394a) ended in `startup_failure`.

## Stage 1

Migration `0096_part_c_hardening.sql` (the dev database is at 0074: `pnpm db:migrate` is the owner's; it therefore has no Part C rows and no orphans).

- Composite tenant keys: `xp_events` / `xp_ledger` (offering, program), `leaderboard_marks` / `_state` / `_rows` (batch or program through generated columns),
  `program_stats` (batch within its program), `program_item_stats` (item), `program_skill_stats` (skill), `diagnostic_scores` (program, skill). Added `NOT VALID`, then validated.
- Orphans: the migration removes them first and prints a count per table. On the freshly migrated test databases every count is 0; no database with Part C data exists to count.
- Read-time filter: boards, recommendations, program numbers (`updating` flag added to `CohortAnalytics`).
- `reward.manage`: held by `institution_admin` only; a trainer gets 403 on all its routes and on changing a role. The matrix already had a row per route.
- A trainer's "normal member list" is the class list of the offering (`GET /offerings/:id/participants`); `GET /members` and the batch learner list are the administrator's. Stage 4 adds a trainer's own batch view.

Decisions made for the owner:
1. Program numbers are withheld (not recomputed in the request, not patched) between a removal and the next refresh.
2. `source_id` of the XP ledger stays without a key (polymorphic).
3. The ledger restricts deletes; queues and derived rows cascade.
4. Board ranks keep a gap until the next refresh.

Local verification: backend 2,919 + 102 serial tests, frontend 464, E2E 107 (both formerly flaky specs passed, nothing changed in them), demo E2E 5,
lint, typecheck, build, `bundle:check`, `docs:permissions --check`, secrets scan. Lighthouse on the laptop: one page under budget (Class
progress 88; runs 87 / 95 / 88; the page and its code are unchanged in this stage; the last CI run had it at 96): CI is the check.

Open items: none yet.

## Stage 2: learner screens

No migration. Routes: `/learn` (my programs), `/learn/programs/:id` (progress, placement test, locked items with the rule in words, suggestions, skills),
`/learn/achievements`, `/learn/leaderboards`, `/learn/certificates`, public `/verify/:code`. Code: `frontend/src/features/learning/`.

Backend changes made for the frontend:
1. `GET /me/programs`, `GET /me/programs/:programId`, `GET /me/programs/:programId/skills` (signed-in member, own enrolments only; budgets 4 / 4 / 5, default
   rate tier, cross-college and not-enrolled tests in `backend/test/training.me.test.ts`).
2. `GET /me/rewards` also returns `today` (college-local day) and `forgivenDays` (newest first, at most 30).
3. A certificate's `verifyUrl` is now the page `/verify/<code>`; the API address still answers.
4. Demo seed: `backend/src/demo/training.ts` (program IRC, batches A and B, skills, placement test, one unlock rule, XP with a forgiven day, boards, one certificate).

Decisions made for the owner:
1. The learner area is ONE lazy section route (`/learn`, `/learn/$`) with a chunk per page and a preload from the loader, so the entry chunk does not grow
   (119.5 KB login load, unchanged). Stages 4 and 5 use the same shape.
2. Three route preloads (members, departments, gradebook) moved from the router into their feature `api` modules for the same reason.
3. "My learning" is in the navigation of every signed-in member; an empty state says why there is nothing.
4. Your own leaderboard row always shows your name (the API does that); others are anonymous until they opt in.
5. Lock and badge dates use the browser's locale (learners are not sent the college time zone); streak days are college days.
6. In the demo, the instructor who trains batch A now also instructs the second course.

Open items: demo questions of the listening / speaking / writing types come with stage 3.

## Stage 3: the exam player for the newer question types

No migration. Code: `frontend/src/features/assessments/exam/types/` (inputs, recorder, upload store, audio player, rubric view),
`assessments/ResultParts.tsx`. Matching uses selects, ordering uses up / down buttons: nothing depends on dragging. The recording is uploaded the
moment it stops; the upload lives outside the screen (up to 6 tries with backoff, then a button; again when the connection returns), one request key per take.

Backend changes made for the frontend:
1. `Permissions-Policy`: `microphone=()` -> `microphone=(self)` (the old value made recording impossible in any browser).
2. CSP `media-src` also gets the storage origin when one is configured (production Cloud Storage), or the audio could not play there.
3. Demo: `backend/src/demo/practice.ts` (a practice quiz with the six newer types; two classmates handed it in, so two attempts wait for a grade).

Verified in a real browser: Chromium records WebM / Opus from a fake microphone and the server's byte check accepts it. MP4 / AAC and Ogg are
accepted by the server's parser (its unit tests) but were NOT recorded by a real Safari or Firefox.

Decisions made for the owner:
1. "Replay limit" and "transcript" are NOT built: a question has neither field, and a limit kept only in the browser would not be one.
2. A take not yet uploaded is kept in memory only: a reload during an upload loses it (the browser warns before leaving).
3. Handing in does not wait for an upload; the dialog says which question is still uploading, and the result page says how each ended.
4. The question bank screen still cannot WRITE the six newer types (they come from the API or the demo): not asked for in any stage.

## Stage 4: trainer screens

No migration. Routes: `/trainer` (grading queue), `/trainer/attempts/:offeringId/:attemptId`, `/trainer/batches`, `/trainer/import/:courseId[/:importId]`
(linked from the question bank). One lazy section, a chunk per page (`frontend/src/features/trainer/`). Navigation: "Grading queue" and "Batch analytics" for
people who teach.

Backend changes made for the frontend:
1. `GET /me/grading-queue` (filters: pending / graded, the caller's own batch, assessment; keyset) and `GET /me/teaching-options` (the caller's batches and the
   assessments with hand-marked answers). Signed-in members; only courses where the caller may grade; budget 4, default rate tier, cross-college and
   cross-course tests in `backend/test/grading-queue.test.ts`.
2. The grading script also returns `gradedByName` and `gradedAt` per question.
3. Type exports `ScriptDto` and `GradeRequest`.
4. Lighthouse data (`frontend/scripts/demo-programs.mjs`): the instructor trains the batch, which has five learners.

Decisions made for the owner:
1. The queue is across all of the grader's courses; the existing per-assessment grading page stays as it was.
2. Writing and speaking are marked by the rubric only on these screens (the API also takes a plain score).
3. The question editor's type menu is unchanged; the newer types got display names in lists and grading screens (they showed the raw code or nothing).
4. The import page does not ask first whether the person may import: the server's refusal is shown when they try.
5. The batch numbers have no export here (the college-wide export is in stage 5).

CI Lighthouse of 376a3b9: Grading queue 95, Batch analytics 95 (accessibility 100); every other page 95 or more.

## Stage 5: admin screens

No migration. One lazy section (`/training`, `/training/$`, `frontend/src/features/training/`): programs, a program (details, stages and classes,
completion rules, skills with targets, batches), a batch (trainers, learners, the removal sentence), skills and question tags, XP and badges,
certificates and their signing state, program analytics with a CSV export, spoken-answer counts (read only), unlock rules of a class
(`/training/unlock/:offeringId`, linked from the program page and, for the class's instructor, from the course builder). Navigation group "Training".

Backend changes made for the frontend:
1. `GET /training-batches/:batchId/trainers` (`training.read`, at most 200, names through `lms.member_identity`).
2. `GET /recordings/status` (`privacy.erasure.approve`, counts only).
3. Type exports for the admin contracts. Both routes: authz matrix, default rate tier, cross-college test (`backend/test/training.admin-reads.test.ts`,
   `recordings.test.ts`).

Decisions made for the owner:
1. There is no certificate template editor: the backend has one fixed layout. The page says so. Issuing and revoking certificates have no screen.
2. The CSV export is made in the browser from the numbers on screen; cells starting `= + - @` tab or CR get an apostrophe.
3. Unlock rules are written by instructors of the class only (the existing server rule); administrators read them.
4. Not editable here (kept as they are when a form is saved): skill level thresholds, program level thresholds, stage order and deletion, milestone
   item, practical items, "final passed". Unlock overrides for one learner have no screen. Skill tags are set on questions only.

Local verification: backend 2,947 + 102 serial tests, frontend 501, E2E 107, demo E2E 18, lint, typecheck, build, `bundle:check` (login load
119.7 KB, as after stage 4; it was 119.5 after stage 2: each new section adds its two routes), `docs:permissions --check`, secrets scan.
Two browser runs failed first because Windows ran out of virtual memory (Resource-Exhaustion events at the minutes the API and the test runner
died; the PDF viewer spec was only the first one running); the third run passed unchanged. Lighthouse on the laptop under the same memory
pressure missed four pages (Class progress 87, Exam result 86, Program 89, Training program 89): CI is the check.

CI Lighthouse of 7a9d727: Training programs 95, Training program 92; Course (learner) 91 on that run (95 the run before; blocking time was
about three times higher on every page of this run).

## Stage 6: polish and proof

- Screenshots of every new screen at 1280 / 768 / 360 px in `docs/ui-review/irc/` (no sideways scrolling, none missing);
  `UI_ONLY=irc node scripts/ui-review.mjs irc`.
- `docs/irc-frontend.md`, `docs/adr/0031-audio-recorder-and-upload.md`, demo walkthrough section B2 (and "certificates" removed from its
  "not built" list), `docs/irc-backend.md`, CLAUDE.md.
- No application code changed in this stage.

Local verification: backend 2,947 + 102 serial tests, frontend 501, E2E 107, demo E2E 18, lint, typecheck, build, `bundle:check`,
`docs:permissions --check`, secrets scan. Local Lighthouse: Class progress 89, every other page 90 or more (CI is the check).

CI of 72cde88: push run 47986994432 green; dispatch run 47987021493 green including `flakiness`. Three Lighthouse runs (both runs above and a
rerun of the push run's job), all budgets met, accessibility 100 everywhere. Every page was 92 or more in runs 1 and 2; in run 3 Class progress
scored 91 (94 and 95 before; blocking time 233 ms against 86 to 118: a slower runner). The page is not changed by this work, but the "2 points
above budget" rule was missed once.

All stages are finished. Open for the owner: `docs/irc-frontend.md` "Not built" and "Not verified"; `pnpm db:migrate` on the dev database.

## After stage 6: the service-worker spec that failed once

CI run 47991331551 (b4815f5, a docs-only commit) failed in `e2e`: spec 19 "VERSION SKEW" still saw the old worker after 40 s. Its trace shows
the new worker installed and never activated. Cause: the spec asked the OLD worker for its version about once a second while it was being
replaced, and a browser does not replace a worker that has an event in progress. Reproduced with a harness: messages every 5 ms to the old
worker left 7 of 8 pages in exactly that state; about 130 runs without that traffic never did (at one a second it is rare: it did not recur in the
harness). The spec (and the same wait in the exam-update test) now waits for the page's own reload and only then asks the new worker.
No application code changed: the app sends the old worker nothing on a timer.

# Part E: gaps of the IRC frontend report (owner, 2026-12-08)

Stages: 1 deploy workflow; 2 question editor for the newer types; 3 certificates (list, revoke, re-issue); 4 recording safety;
5 program editing gaps; 6 Lighthouse margin and proof. After each: full verification, commit, push, CI green.

## E1: deploy workflow

Run 47900009265 (`startup_failure`, 0 jobs, over after 2 seconds). No defect of the workflow file explains it: the same file ran
normally 54 times before and after (run 42 at 18:48 UTC and run 44 at 20:53 UTC on 2026-12-07), and actionlint accepts it. GitHub's
status page has a critical "Disruption with GitHub Actions", opened 19:29 UTC, ten minutes after the run (19:19 UTC). That the outage
caused it is the likely reading, not a proven one: the run has no log.

Found while reading the file, a real defect that would have failed the first staging deployment: the web image's build command held a
literal `\n`, which the shell passes to `docker build` as an extra argument `n`. The build commands are now `infra/build-images.sh`,
the workflow has a `dry_run` input that runs exactly them without a cloud account, and the CI job `workflows` runs actionlint 1.7.12
(pinned, checksum) with shellcheck. Not run locally: shellcheck (not installed here).

The dry run (`gh workflow run deploy.yml -f target=staging -f commit=4c488a1... -f dry_run=true`) is run 48115797323: all four images
built, staging and production skipped, nothing deployed. CI of the stage's second commit (e316a90): run 48117014834.

## E2: the question editor writes every type

- The editor (the same dialog, wider, now a lazy chunk) writes all 12 types, with a preview drawn by the exam's own inputs
  (`exam/AnswerInput.tsx`), a "Before you can save" list, and the sentence that an edit never rescores finished attempts.
- Listening and speaking: audio prompt through the signed course upload, limits shown (25 MB, 15 minutes; a test fails when they drift
  from the server's), player, replace, remove. Writing and speaking: choose or build a rubric inside the dialog.
- Skill tags with weights, shown only with `skill.manage`, saved by a second call after the question.
- The import page says which types a file holds and links to `?new=<type>` for the others.
- No backend change, no migration.
- Decisions: the editor requires a rubric for speaking too (the server requires it for writing only); the preview orders matching choices
  and ordering steps by text.
- Found and fixed on the way: reopening a question showed the skills cached from before the save (a later save would have removed them);
  an axe failure in the recording notices of the result page; the essay step of spec 10 could pass before the question was saved.
- Tests: `frontend/test/question-editor.test.tsx`, E2E `23-question-editor.spec.ts` (author every type, a learner answers each, scores and
  pending review, an edit leaves the past score alone).
- Verification: frontend tests (508), lint, typecheck, build, bundle budgets, full E2E (109 passed, 1 failed), `docs:permissions --check`,
  secrets scan. The backend suite was not run locally (no backend file changed; CI runs it).
- The failed test is spec 19 "THE BUILD WITH THE WORKER OFF" (the installed worker was still registered after 40 s). Reproduced: the retiring
  worker was installed but still waiting, the old one active. Fixed in the next stage's commits (below). CI of this stage: run 48134604141.

## E3: certificates

- A real weakness found while fixing the failure above: with `VITE_SERVICE_WORKER=off`, removal depended on the browser activating the retiring
  worker, which it can hold back. The page now removes an installed worker itself. (First attempt, unregistering inside the worker's `install`,
  deadlocks and was dropped.)
- Certificates: issue from the batch page, revoke with a required reason and re-issue on `/training/certificates`; the holder sees "revoked" with
  the date. Revoke and approve already had step-up, an audit row in the same function and cross-tenant tests; the public check was unchanged.
- Backend: no new endpoint. Migration 0097: revocations are written to the ledger outside the database and re-applied after a restore. A reason of
  spaces only is now a 400 (it would have been a 500).
- Decision: the revocation reason is not written to the ledger (free text, possibly about the person).
- Tests: `certificates-admin.test.tsx`, a restore case in `training.certificates.test.ts`, revoke and re-issue in the demo walk.
- Verification: backend 2,951 + 102 serial, frontend 514, E2E 110, demo walk 18, lint, typecheck, bundle budgets, secrets scan,
  `docs:permissions --check`; the worker-off test 40 times in a row. Migration 0097 is not applied to the dev database.
- CI run 48149340460: all jobs green.

## E4: recording safety

- Handing in waits (up to two minutes) while a recording is on its way and never submits over one that did not arrive; the leave-page warning is
  shown only while an upload is running.
- An unsent recording is kept in the browser (IndexedDB) and sent again after a reload; deleted on save, hand-in, close, sign-out, 401, a different
  user and expiry. Documented in `docs/data-retention.md`; the learner is told on the question.
- Listening prompts: optional play limit (counted by the server) and a transcript the learner may open. Migration 0098; one new route
  `POST /offerings/:id/attempts/:attemptId/questions/:position/plays` (2 round trips, default limit tier).
- E2E spec 24 on Chromium, Firefox and WebKit. Locally Chromium and Firefox record (WebM / Opus); WebKit on Windows has no `MediaRecorder`.
- Decisions: "Keep working" and "Hand in without it" are offered; at time-up the answers go in at once and the page stays for the upload; a
  transcript that is not shown to learners is stored with the answer key.
- Honest limits: a learner with browser tools can save a limited audio during a permitted play; a play whose response is lost is still counted;
  a browser never opened again keeps its copy.
- Verification: backend 2,957 + 102 serial, frontend 529, E2E 116, demo walk 18, lint, typecheck, bundle budgets (login 119.9 KB), secrets scan,
  `docs:permissions --check`. Migration 0098 is not applied to the dev database.
- CI run 48165235694: all jobs green. On the CI (Linux) runner too, WebKit has no `MediaRecorder`: recording in WebKit / Safari is not tested anywhere,
  only the "cannot record" message. Chromium and Firefox record WebM / Opus there.

## E5: program editing gaps

- Program page: level thresholds, stage order (move up / down), remove a stage, a milestone assessment per stage, practical assignments in the completion rules, delete the program.
  Milestone and practical items were small (the API had them): both are built.
- Soft delete of a program (migration 0099, `DELETE /training-programs/:programId`, 8 round trips), refused with the number of enrolled learners.
- `/offerings/:id/overrides`: one learner, one locked module or item, reason, optional end; the learner sees "Opened for you".
- Decisions: new permission `unlock.override` for instructors AND assistants of the class and institution admins (before: administrators only); a stage is still deleted for
  good (only while there is no batch); granting over an override in force changes nothing (revoke first); the end time is entered in the browser's own time zone.
- Fixed on the way: the completion rules offered every item as "must finish" although the server takes assessments only; a rule-locked item without a date read "Available from"
  with nothing after it.
- Tests: `training.programs.test.ts` (deletion, a held-lock race), `training.unlock.test.ts` (trainers, expiry, other college), `program-editing.test.tsx`, E2E spec 25.
  The one old assertion that an instructor gets 403 for an override was changed: the rule changed.
- Stage 5 verification: backend 2,965 + 102 serial, frontend 533, E2E 118, demo walk 18, lint, typecheck, bundle budgets (login 120 KB),
  secrets scan, `docs:permissions --check`. Migration 0099 is not applied to the dev database. CI run 48175204645 (commit 73cdd57): all jobs green.

## E6: Lighthouse margin and proof

- Trace first (`LH_RUNS`, `LH_ONLY`, `LH_SAVE_DIR`). Training program scored 71 locally: the cause was long tasks from drawing six cards and one outline request per
  course issued before first paint. Fixes: `offscreen-lazy` on the below-the-fold cards, the outline requests (only for the two item pickers) start 1 s after first paint with a
  "Loading..." option meanwhile. Locally 92, level with a sibling list page measured in the same session. No budget was changed.
- Class progress and Video item had medians of 93-95 in the last three CI runs (3+ points); not changed.
- New pages in `frontend/scripts/lighthouse.mjs`: question editor (reserved editor height, `offscreen-lazy` on bank rows), certificates admin, unlock overrides. Accessibility 100
  on all of them (fixed: options without text had an empty label).
- Screenshots at 360, 768 and 1280 px of the question editor (both examples), unlock overrides and the re-taken program page: `docs/ui-review/irc/`.
- `docs/demo-walkthrough.md` B2 has the new rows (program editing, overrides, question editor, certificates).
- CI runs 48247740905 (push 844858f; the `verify` job was re-run once after an apt timeout installing LibreOffice, no test involved) and 48252677046 (the one flakiness
  dispatch): all jobs green. Lighthouse medians of 3, both runs: Class progress 95, Video item 95, Training program 94, Program 95, Question editor 99-100,
  Certificates 95, Unlock overrides 100; every page 94 or more, accessibility 100 on every page. No page is under the 2-point margin (lowest: Training program, 94).
