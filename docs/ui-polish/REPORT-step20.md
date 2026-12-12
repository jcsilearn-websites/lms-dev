# Step 20 report

**Read first: the login photographs are NOT installed.** Scripted downloads from Unsplash were refused (401) and further attempts were blocked, so no real photographs could be fetched. Generated
illustrations were deliberately not substituted: the panel shows a neutral dark gradient and the slideshow machinery (5 s, 800 ms fade, dots, pause, reduced motion) works and is tested. Drop six photos in and list
them in `frontend/src/features/auth/loginPhotos.ts`; steps are in `docs/ui-polish/login-images.md`.

## 1. Status

1. Login photos: **Partial** (slideshow built and tested; no photographs yet; no per-role images; no branding on the panel).
2. Transparent logo: **Done** (original file, transparent, no plate and no filter in any theme; E2E asserts it in both themes). See the legibility note below.
3. Login form: **Done** (selector removed, logo at the top of the form, none on the image).
4. Consistent numbers: **Done for what could be verified by code and tests**; not every pair was compared in a running browser (see audit).
5. "Current role" block: **Done**.

## 2. The streak mismatch

Cause: two definitions. Home counted days with any activity (sign-in counts, `member_activity_days`); Achievements counts days with XP (`learner_rewards`, `lms.streak_current`). Fix: migration 0108 makes the dashboard
read the rewards streak. Also fixed: Home tiles "Due in 14 days" and "Grades released" showed the length of lists capped at 30 and 5; they now show true totals (`dueTotal`, `releasedTotal`). Principal hint "N active in 30 days"
now says "people" (it counts every role). Instructor "Waiting to grade" equals the grading queue (new parity test). Not fixed / not verified: bell versus list, at-risk counts, career path versus AI lab (needs a running demo). Full table: `docs/ui-polish/consistency-audit.md`; definitions: `docs/metrics.md`.

## 3. What the owner must do

- Run `pnpm db:migrate` (0108) on the dev database; restart `pnpm dev`.
- Add the login photographs (`docs/ui-polish/login-images.md`).
- The learner Home streak shows what Achievements shows; after `pnpm demo:enrich` / activity the demo learner needs a finished item to have a streak.

## 4. Evidence

Frontend vitest 600 passed; E2E 21-brand + 01-auth + 33-one-truth passed (the full E2E run is noted below if finished); backend analytics.api, local-day.boundary, grading-queue passed; lint, typecheck, docs:permissions, bundle:check OK
(login initial JS 124.4 KB of 125). Screenshots: `docs/ui-review/step20/` (login 1366 and 390, admin Home light and dark). Learner, instructor and platform screenshots and Lighthouse before / after were NOT taken.
Commits: bcffc4e, 55b6633 (tag `pre-step20`).

## 5. Decisions

Logo: unchanged original in every theme (owner decision after the first pass, which used a white-silhouette filter). Captions: LEARN, TEACH, TOGETHER, CAREER, PRACTISE, GROW. Streak truth: the rewards streak.

## 6. Known gaps / rollback

No photographs; the dashboard definer function was edited by a new migration only; verification gaps above. Rollback: `git reset --hard pre-step20` on the branch.
