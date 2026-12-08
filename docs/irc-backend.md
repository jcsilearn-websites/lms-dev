# Industry Readiness Certification: the backend in one page

Step 15, parts A, B and C. The screens: [irc-frontend.md](irc-frontend.md). Reasoning: [adr/0028-programs-skills-certificates.md](adr/0028-programs-skills-certificates.md). Numbers: [benchmarks.md](benchmarks.md) ("Step 15").
Privacy: [data-retention.md](data-retention.md), [legal-questions.md](legal-questions.md) question 11. Permissions and every route: [permissions.md](permissions.md).

## What exists

- **Programs** (`/training-programs`): stages (each runs one or more course offerings), skills with levels, completion rules, level thresholds, an optional final assessment.
- **Batches** (`/training-batches`): a cohort of learners and trainers; enrolment makes the course participations (`program_apply`).
- **Skills** (`/skills`, `/skill-tags`): questions and assessments are tagged; scores are exact fractions refreshed by the `skills.rollup` job; reports per learner, batch and weak skills.
- **Unlock rules** (after a prerequisite, minimum score, date), enforced in the learner item gate; staff overrides with a reason.
- **Evaluator** (`POST .../learners/:id/evaluate`, `POST /training-batches/:id/evaluate`): deterministic, every rule with a reason, append-only snapshots.
- **Certificates**: approval (optional platform approval), signed immutable record with a check-digit number, public verification, revocation, PDF job.
- **Monitor** of a batch (who is behind, eligible, level counts), a counts-only summary, private trainer notes.
- **Privacy**: data export of enrolments and certificates, erasure scrubs notes and deletes the PDF, retention in `data-retention.md`.

## Part B: question types, spoken answers, bulk import

- **Types**: matching, ordering, fill in the blanks (case and spacing rules per question), listening (audio prompt, several items), writing (rubric), speaking. Skill scores stay exact fractions. An attempt with work a person has to mark is
  "pending review": the evaluator says "awaiting review", never zero.
- **Spoken answers** ([adr/0029-audio-answers.md](adr/0029-audio-answers.md)): object storage only, checked from the bytes (10 MB, the question's own length, at most 10 minutes), heard by the learner, the offering's instructors and assistants and
  an administrator of the college, every fetch audited, in the data export, deleted by both kinds of erasure.
- **Bulk import** (`/courses/:courseId/question-bulk-imports`): templates (CSV, XLSX), upload with a `requestKey`, check in the background with a per-row error report, confirm, all rows or none. 5,000 rows, 5 MB, 500 characters a cell. The same
  rows are never created twice in a course. Skill tags (`key:weight;key`) need a person who may manage skills and teaches the course.
- **Measured**: [benchmarks.md](benchmarks.md) ("Step 15 B"): 5,000 rows checked in 0.7 s and created in 0.65 s.
- Screens: [irc-frontend.md](irc-frontend.md).

## Part C: XP, leaderboards, placement, recommendations, program numbers

Reasoning and rules: [adr/0030-xp-ledger.md](adr/0030-xp-ledger.md). Numbers: [benchmarks.md](benchmarks.md) ("Step 15 C"). Screens: [irc-frontend.md](irc-frontend.md).

- **XP, streaks, badges** (`/me/rewards`, `/me/rewards/ledger`, `/badges`, `/rewards/settings`): an append-only ledger, one award per thing, daily cap, college-local days, badges as data. `pnpm rewards:rebuild`.
- **Leaderboards** (`/me/leaderboards`, `/leaderboards/:kind/:boardId`, `/me/leaderboard-preference`): one batch or program of one college, weekly and all-time, names only by choice.
- **Placement and recommendations** (`PUT /training-programs/:id/placement`, `/me/programs/:id/recommendations`, `/recommendations/settings`): the one skill scorer; every suggestion carries its reason.
- **Program numbers** (`/training-programs/:id/analytics`, `/training-batches/:id/analytics`): completion, time to complete, drop-off by item, skill gap, certificates, XP and streaks, with "as of"; only the head count below 5 learners.
- Content items can now be tagged with skills (`/skill-tags`, kind `content_item`).
- Jobs: `rewards.award`, `leaderboards.refresh`, `cohorts.refresh` (`REWARDS_REFRESH_SECONDS`).

## Installing a program: `pnpm program:install`

```
pnpm program:install --file backend/program-packages/irc.example.json --slug <college> [--term <term id>] [--dry-run]
pnpm program:install ... --allow-production --confirm-production <college slug>     # only for a production database
```

- Needs the owner connection (`DATABASE_URL`) and a college that already has an academic year with a term (or pass `--term`).
- **Guards** (same family as `demo:seed`): refuses `NODE_ENV=production` / Cloud Run and any database host not on this machine or `PROGRAM_INSTALL_ALLOWED_HOSTS`, unless
  BOTH `--allow-production` and `--confirm-production <the slug typed out>` are given. The slug of the college is the confirmation, so a command copied from a runbook cannot be pointed at another college by editing one word.
- **What it writes**: courses, one **draft** offering per course (the college publishes), modules, items (text, assessment, assignment), skills (reused by key when the college has them), the program (draft), its stages
  and skill rules, completion rules and level thresholds. **It writes no question, learner, mark, setting or file.**
- **Idempotent per college, code and version**: the same version again changes nothing and says so; another version of an installed code is refused (an upgrade is not built); a program with the same code that was
  not installed from a definition is refused. One transaction, an advisory lock per college and code, one audit row (`program.package_installed`, source `owner-cli`).
- **Isolation**: every statement names the tenant; `test/program-install.test.ts` snapshots every tenant table of a second college before and after and requires them identical, and checks that a failure leaves nothing behind.
- After installing: review the draft program under Training programs, add the questions to the assessments, publish the offerings, activate the program.

### The definition (`formatVersion: 1`, validated by `src/program-package/definition.ts`, every problem reported at once)

`code`, `version`, `title`; `skills[]` (key, name, optional levels, `minPercent`); `courses[]` (code, modules, items with a stable **key**; assessments may carry `passingScore` and `skillTags`);
`stages[]` (course codes, optional `milestone` item key); `completionRules` (`minLearningPercent`, `mandatory`, `practical`, `finalPassed`, `minFinalPercent`); `final`; `levelThresholds[]` (strictly ascending).
Rules and items refer to items by key; a reference to an unknown key, a course in no stage, a rule that could never be met is a validation error.

The example, `backend/program-packages/irc.example.json`: four quarters, a milestone assessment per quarter, a final assessment, completion at **85 % learning completion**, the mandatory assessments passed, a minimum
percentage in the key skills, the final assessment passed, and three levels.

## Measured at 5,000 learners (after migration 0084)

`pnpm --filter @lms/backend run bench:training`, 2026-12-07, one laptop, 5,000 learners with 200,000 answered questions. Method and the findings behind migrations 0082 and 0084: [benchmarks.md](benchmarks.md) ("Step 15").

| Measurement (median of runs)                               | Fresh college | After ANALYZE        |
| ---------------------------------------------------------- | ------------- | -------------------- |
| Skill rollup, every learner recomputed (10 batches of 500) | 3.4 s         | (nothing left to do) |
| One learner evaluated (`program_evaluate`, every rule)     | 14 ms         | 7.9 ms               |
| Batch job: 5,000 learners evaluated, 200 per transaction   | 58 s          | 34 s                 |
| Enrolment applied to the whole batch, nothing to add       | 267 ms        | 254 ms               |
| Enrolment brings back every participation of the batch     | 1.9 s         | 1.8 s                |
| One learner removed from the batch                         | 0.5 ms        | 0.4 ms               |
| Monitor, first page of 50 / page 50 of 100                 | 5.6 / 4.9 ms  | 4.6 / 4.9 ms         |
| Monitor, filter "eligible"                                 | 13 ms         | 13 ms                |
| Batch summary (counts for the whole batch)                 | 75 ms         | 75 ms                |
| Skill report, one learner / the whole batch                | 0.4 / 11 ms   | 0.3 / 8.7 ms         |

## Not built

Package install from the product, upgrades, scheduled batch re-evaluation, certificate PDF font embedding: [post-launch.md](post-launch.md) section 5. Speech recognition (by design); malware scanning of audio; XP backfill of past completions and clawback after a regrade.
