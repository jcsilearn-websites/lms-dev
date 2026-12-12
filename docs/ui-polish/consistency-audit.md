# Consistency audit (step 20, package C)

## The streak mismatch: cause

Two definitions under one name. Home "Day streak" came from `lms.learner_dashboard` and counted consecutive days in `member_activity_days`
(a sign-in or any request is a day). Achievements came from `learner_rewards` / `lms.streak_current` and counts days with an XP ledger row
(finishing an item). The demo learner had signed in today (Home: 1) but earned no XP on a streak (Achievements: 0).
Fix: migration 0108 makes the dashboard read the rewards streak; both now call `lms.streak_current` on the same row. Test: `analytics.api.test.ts`
(activity alone gives 0; a ledger run gives 3 on BOTH `/me/dashboard` and `/me/rewards`), `local-day.boundary.test.ts` (rewritten onto the rewards rule).

## Inventory (code-level; values were NOT compared in a running browser in this pass)

| Metric                                  | Places                                 | Finding                                                                             | Action                                      |
| --------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| Day streak                              | Home, Achievements                     | two definitions                                                                     | fixed (0108)                                |
| Due in 14 days                          | Home tile                              | tile showed the length of a list capped at 30                                       | `dueTotal` true count                       |
| Grades released                         | Home tile                              | tile showed the length of a list capped at 5 (could never exceed 5)                 | `releasedTotal` true count                  |
| Waiting to grade                        | Instructor home, grading queue         | same source family (live), differs only by filter                                   | parity test added (`grading-queue.test.ts`) |
| Active in 30 days                       | Principal home hint next to "Learners" | counts people of every role, read as learners                                       | hint now says "people"                      |
| Learners                                | Principal home                         | learners with a department only (hint says so)                                      | documented in `docs/metrics.md`             |
| Invitations / gradebooks                | Principal home                         | first page with "+" when more                                                       | already labelled                            |
| Enrolled / completed / average progress | Home tiles, My courses                 | Home derives them from `/me/courses` + `/me/progress`, the same reads as My courses | no second source                            |
| XP, badges, certificates, rank          | Achievements, boards                   | single source (`learner_rewards`, boards)                                           | none                                        |
| Platform colleges / members             | Platform home                          | sums of the colleges list read                                                      | none                                        |

Not verified here (needs a running stack): bell count versus list, At-risk counts versus the instructor tile, My career path versus AI Lab progress.
