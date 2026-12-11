# Step 17 report: AI Industry-Ready, Professional Track

## Status

| Brief item                                           | Status         | One line                                                                                                                                 |
| ---------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 3. Curriculum scope                                  | Done           | Every listed topic is mapped to a lesson in `blueprint.json`; `curriculum:check` enforces it (coverage as mapped, not judged by a human) |
| 4. Style guide, blueprint, check, outcomes and CO-PO | Done           | The PO list is a draft from general knowledge, not verified                                                                              |
| 5. Lessons                                           | Done           | 110 lessons, about 135,000 words                                                                                                         |
| 6. Question banks and quizzes                        | Done           | 1,153 questions; module quizzes, 12 level exit exams, one final                                                                          |
| 6. Independent key audit                             | Partial        | Two blind solvers for Advanced and final, one for the rest; about 14 reworded questions not re-solved                                    |
| 7. Assignments and capstones                         | Done           | 12 level assignments, 4 domain capstones, 1 industry capstone, with rubrics                                                              |
| 7. Lab auto-check hooks in assignments               | Not done       | Assignments are marked by a person with the rubric                                                                                       |
| 7. Viva bank and faculty pack                        | Done           | At least 37 viva questions per domain; teaching notes, two semester plans, assessment blueprint, rubrics                                 |
| 3. Industry alignment                                | Partial        | CEH could not be verified (the vendor's pages refused the fetch) and is marked so                                                        |
| 8. New labs (Tier 2)                                 | Not done       | None started. The four existing labs are linked from the career path                                                                     |
| 9. Package, loader, install                          | Done           | `pnpm curriculum:pro:install`; installed on `demo-nilgiri`, second run reported unchanged                                                |
| 9. Demo data                                         | Done           | 30 demo learners with activity                                                                                                           |
| 9. Career path and staff curriculum screens          | Done           | Plus code blocks and tables in the lesson reader, print button                                                                           |
| 9. Screenshots looked at                             | Done           | `docs/ui-review/curriculum/` (light, dark, 768, 375 px)                                                                                  |
| 11. Real-model validation of new challenges          | Not applicable | No new lab or RAG challenge was made; no real model call was used for this step                                                          |

## Numbers

| Domain                      | Lessons F / P / A | Words  | Quiz F / P / A | Exit F / P / A | Final |
| --------------------------- | ----------------- | ------ | -------------- | -------------- | ----- |
| LLM and PaLM                | 8 / 9 / 11        | 34,625 | 49 / 54 / 66   | 36 / 59 / 36   | 16    |
| Generative AI and prompting | 6 / 9 / 9         | 32,864 | 36 / 54 / 45   | 36 / 37 / 36   | 16    |
| Power BI and analytics      | 7 / 10 / 11       | 32,597 | 42 / 52 / 55   | 36 / 42 / 37   | 16    |
| Cyber security              | 8 / 11 / 11       | 35,250 | 48 / 66 / 58   | 36 / 36 / 37   | 16    |

Question types: single choice 814, numeric 129, multiple choice 98, matching 42, ordering 36, fill in the blank 22, true or false 12.
Difficulty: easy 234, medium 593, hard 326. Answer positions of single-choice questions: A 26%, B 25%, C 25%, D 24%. The correct
option is strictly the longest in 30%. Per-level detail: `stats.md`. Assignments: 17. Starter files: 89. New labs: 0.

Key audit (`key-audit.md`): Advanced and final 434 questions, both solvers agreed with every key; the other 719 had 714
agreements, 5 disagreements (2 solver errors, 3 ordering questions reworded). The solvers are the same model family as the
writers, so agreement is evidence of consistency, not of correctness.

Code in lessons (`snippets.md`): 151 marked blocks, 118 executed, 33 checked against documentation only, 0 failures.

## Evidence

Run on the development laptop on 11 December 2026 (IST):

- `pnpm test` (backend, unit and database): 3,449 passed, 1 failed, 10 skipped. The failure was an outdated rich-text test that expected code blocks to be refused; it was updated (stricter malformed cases added) and its file passes (44 tests).
- Backend serial files, one worker: 102 passed, 2 skipped.
- Frontend `vitest run`: 592 passed.
- `pnpm e2e`: 127 passed, 1 failed (a click on Sign in hung in the AI Lab spec); that spec passed when run alone (2 of 2) and in CI.
- `node scripts/e2e-demo.mjs`: 20 demo specs passed, then the track was installed and the 2 curriculum specs passed.
- `pnpm lint`: Biome and layering rules clean. `pnpm curriculum:check`: complete. `pnpm curriculum:snippets`: 0 failures. `pnpm bundle:check`: passed when run after the screens were built.
- Real install on `demo-nilgiri` twice: 13 courses, 110 lessons, 1,153 questions, 47 quizzes and exams, 17 assignments, 89 files; the second run reported unchanged.
- `pnpm typecheck` (backend and frontend): passed. An earlier attempt stalled (the laptop appears to have slept) and was stopped.

CI: run 48708912743 on `7cc9cd7` passed every job except `verify`: two assertions of the backup restore drill counted rows before the background "active today" write had landed (0 counted, 2 in the backup). The test now waits for background work before counting (22 of 22 pass locally); the product code is unchanged. The run on the fix commit is the one to check: `gh run list --workflow CI`.

Commits since the tag `pre-curriculum-pro`: `git log --oneline pre-curriculum-pro..HEAD`.

## What could not be verified

- DAX and M were never executed; no file from a real Power BI Desktop exists.
- CEH exam code and weights; the PaLM API shutdown date against a Google page; a few dates listed in `sources.md`.
- The DPDP Rules text was checked against a third-party copy of the Gazette; confirm on egazette.gov.in.
- Most lessons still cite the OWASP LLM Top 10 **2025** edition by name; the 2026 edition exists. One LLM lesson teaches 2026,
  and the Security AI lesson shows both numberings.
- The CO to PO mapping uses a generic PO list; the college's own PO and PSO statements are needed.
- Dark mode and phone widths were checked by eye on the new screens and one lesson, not on every lesson.

## What needs a human subject expert before it is shown as authoritative

- The answer keys and explanations (no person has reviewed them), especially before any graded use.
- The law and compliance passages (DPDP, IT Act, CERT-In, EU AI Act).
- The AGI seminar for balance.
- The security lessons for what a college is willing to teach.
- Difficulty: the Advanced banks were never tried on real students.

## Decisions

See `decisions.md` (14 entries). The main ones: held-out exit questions; practice quizzes show explanations at once
(migration 0105); code blocks and tables added to rich text; the loader uses the product's own services; no unlock rules;
labs left out in favour of verification.

The starter program (`ai-industry-ready.json`, code AIIR) was not edited, upgraded or removed. This work did not install it on `demo-nilgiri`.

## Commands you still need to run

None for the local demo: migration 0105 is applied to the dev database and the track is installed. For any other database:
`pnpm db:migrate`, then `pnpm curriculum:pro:install --slug <college>`.
