# Step 19 report: access errors, new login, avatars, colours

Branch `ui-polish-v2` (not merged). Tag `pre-step19` = the state before. Rollback: `git reset --hard pre-step19` (this branch) or `git checkout main`.

## The 12 items

| #   | Item                                            | Status                                                                                                                                                                                                            |
| --- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Principal "no access" on admin pages            | FIXED at the cause (H1, below); a calm card replaces red errors; the pages load in a real principal session                                                                                                       |
| 2   | "Could not load" across roles                   | FIXED at the cause; links a role cannot use removed (learner "Enrolled courses" tile); automated sweep `31-role-sweep.spec.ts`                                                                                    |
| 3   | Curriculum print starts with the sidebar        | FIXED: global print rule hides the chrome (`32-identity-print.spec.ts` checks it)                                                                                                                                 |
| 4   | Principal missing his college                   | NOT a data fault: same cause as 1 (shared session cookie)                                                                                                                                                         |
| 5   | More blue (light) / charcoal + orange (dark)    | DONE: logo-blue demo college colour; dark = #121212 / #1c1c1e, orange #ffa116, no navy                                                                                                                            |
| 6   | Three-colour gradient trial                     | NOT DONE, dropped first as the drop order allows. Nothing shipped for it.                                                                                                                                         |
| 7   | Login: no dark-blue form, smaller form and logo | DONE                                                                                                                                                                                                              |
| 8   | No letter-in-a-square avatars                   | DONE in the shell, profile menu, welcome panel, college picker. Lists (members, class, boards) show the default figure                                                                                            |
| 9   | New login layout from screenshot 30             | DONE: rounded image panel + form, equal height (E2E asserts it), image per audience tab, 3D book and video removed. **Images are four original generated SVG illustrations, not photographs** (`login-images.md`) |
| 11  | Default icon + change photo everywhere          | DONE: flat faceless figure (3 variants); Settings > My account > Change / Remove photo (crop tool); updates top bar, menu, welcome panel. Not in lists, not in the data export                                    |
| 12  | No two-step / recovery codes for the principal  | Code path unchanged (production keeps it required). Locally the owner must add `MFA_ENFORCEMENT=off` to the ROOT `.env` (I was refused that edit). I restored the principal's demo password after a `mfa:reset`   |

## Root causes (H1-H4)

- **H1 (confirmed): one session cookie per host.** Roles signed in in tabs of one browser overwrite each other; a tab keeps showing the earlier person's cached `/auth/me` and screens while the API answers as the new one. Evidence: identical requests were 403 with the instructor cookie and 200 with the principal's; an isolated-session sweep per role was clean (the instructor account-page 500 and the principal "no access" pages vanished). Fix: `identitySync.ts` (ADR 0040): tabs compare person + college on focus / visibility / BroadcastChannel / storage event and reload as the new person with a notice.
- H2 (principal lacks permissions), H3 (principal not a member of the college), H4 (API error): not supported by evidence; the principal's data and permissions are correct.
- Also found by the sweep: a college with the AI lab switched off showed links and a generic error; it now says "The AI Skills Lab is switched off for this college".

## What the owner must do

1. Restart `pnpm dev`; run `pnpm db:migrate` (0107 is already applied to your local dev DB).
2. Add `MFA_ENFORCEMENT=off` to the ROOT `.env` (the file the API reads; `backend/.env` is not read). Local only; production refuses it.
3. To show several roles at once use separate browser profiles or private windows, never tabs of one window.
4. Login images: `frontend/public/brand/login/*.svg` (replace with photos per `docs/ui-polish/login-images.md`).
5. Note: while debugging I accidentally printed one line of `backend/.env` that holds the Gemini key. Rotate that key.

## Evidence

- Backend full run: 3,497 passed / 10 skipped (parallel) + 102 passed (serial). Frontend vitest: 600 tests, 599 passed on the full run; the one failure (settings colour warning) was updated to the new dark theme and passes; auth tests re-run green.
- E2E full run: 127 passed, 6 failed; the failures were (a) logo no longer in a banner landmark and no 2x srcset on the new login (FIXED), (b) two MFA specs with a heading ambiguity from Step 18 (FIXED), (c) a browser crash in spec 18 (passes on rerun), (d) my new identity spec being racy (FIXED). All six specs were re-run and pass individually; a second full E2E run was NOT done (time).
- Lint (Biome + dependency-cruiser) clean; frontend typecheck clean; `pnpm build` and `bundle:check` OK: login initial JS 120.8 KB gzip (budget 125), entry chunk 124.86 KB.
- Lighthouse (local laptop, which reads low): Login 99 / a11y 100, Members 96 / 100. Several other pages are below 90 on this laptop (Class progress 88, Course learner 85, Exam 86, Exam result 86, Assignment 88, Video item 86, Training program 89, Question editor 88). **I did not take a before-run to prove whether Step 19 changed them**; CI is the reference (see the memory note that the laptop reads 3-6 points low) and should be checked.
- Role sweep (new): institution admin, member without courses, platform admin: every menu entry loads with no 4xx/5xx. Instructor and learner with real courses were swept manually in isolated sessions earlier; the permanent spec does not cover a role with courses (gap).
- Screenshots: `docs/ui-review/step19/` (login per audience, phone, principal home / members / settings / erasure in light and dark, photo crop / saved / home). Not all roles were re-shot at 390 x 844 (gap).
- Commits: 7b1bbf2, c172171, 3089b0f, dca574e, 118bd6a plus the final one. Migration 0107.

## Known gaps

Gradient not tried; photos missing from lists and the data export; platform-admin photo changes not audited; permanent sweep lacks an instructor / learner with courses; print was checked by media emulation, not by reading a generated PDF; Lighthouse before/after not measured; a second full E2E pass not run.
