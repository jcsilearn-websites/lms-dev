# Metrics: one definition each (step 20)

A number shown on more than one screen has ONE source. A second implementation, or a frontend recomputation, is a bug.

| Metric | Definition | Window / zone | Computed by | Shown on |
|---|---|---|---|---|
| Day streak (learner) | Consecutive college-local days with an XP ledger row; one missed day is forgiven when no other was forgiven in the 7 days before; two missed days in a row end it | college zone (`tenant_settings.timezone`) | `lms.streak_current(...)` over `learner_rewards` (migration 0091) | Home tile (`lms.learner_dashboard`, migration 0108), Achievements (`GET /me/rewards`), boards, program numbers. Private to the learner. |
| Active days (week strip) | Days with any activity (a sign-in counts) | college zone | `member_activity_days` | Home week strip only. It is NOT a streak. |
| Due in 14 days | Hand-ins and quiz closings in the next 14 days with nothing handed in | now .. +14 d | `lms.learner_dashboard` `dueTotal` (true total; the list is capped at 30) | Home tile |
| Grades released | Released assignment grades and quiz results of the learner | all time | `lms.learner_dashboard` `releasedTotal` (the list is capped at 5) | Home tile |
| Waiting to grade (instructor) | Latest hand-ins without a grade + submitted attempts | live | `analytics.repository` backlog; equals the length of `GET /me/grading-queue` for the same courses (test `grading-queue.test.ts`) | Instructor home, offering dashboard |
| Active today / 7 / 30 days | Distinct PEOPLE (any role) with activity on the local day / window | college zone | `analytics.activeUsers` | Principal home, college dashboard |
| Learners (principal tile) | Learners that belong to a department, summed over departments | rollup day | `GET /reports/organisation?scope=department` | Principal home |

Rules: streak and day buckets use the college zone; "only you can see this" stays (no response for anyone else carries a streak, `analytics.api.test.ts`).
