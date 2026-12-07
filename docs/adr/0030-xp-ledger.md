# ADR 0030: XP ledger, streaks, badges, leaderboards, recommendations, program numbers

Status: accepted (step 15 C, 2026-12-07). Backend only. Migrations 0091-0095.

## Context

Learners earn experience points (XP), keep streaks and badges, and may be ranked inside their batch or program. Awards must survive retries and
replays without paying twice, must not tell a learner a mark before it is released, and are personal data.

## Decision: an event queue and an append-only ledger

1. **Events.** A completion that already exists (item completed, assessment graded, program milestone, certificate issued) writes a row into
   `xp_events` by trigger, in the transaction of the change. If the change rolls back, so does the event.
2. **Ledger.** The `rewards.award` job turns events into `xp_ledger` rows with one statement per learner. The unique key is
   `(tenant, learner, source type, source id)`: **one award per thing, ever**. A retry, a replay, undoing and redoing an item: nothing new.
   The ledger row is the audit record of the award (what, for which source, when, which college day); there is no second row to keep in step.
3. **Append-only for everyone**, also the owner (trigger `xp_ledger_immutable`). The one exception is the erasure of that person while its
   request is executing.
4. **Derived numbers** (`learner_rewards`, `learner_badges`) come from the ledger alone. `pnpm rewards:rebuild --slug <college>` (or `--all`) recomputes them;
   `test/rewards.test.ts` proves the rebuild matches.

Lock order: advisory `rewards:<tenant><membership>` -> `xp_events` rows -> `learner_rewards` row; several learners in membership order. The
erasure core takes the same advisory lock after its own request and membership locks, so a running award cannot write back an erased person.

### Rules (data in `tenant_settings` key `rewards`)

| Rule              | Default                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------- |
| Item completed    | 10 XP (handing in a quiz completes its item, whatever the mark)                          |
| Assessment passed | 50 XP, only once the result is visible to the learner; the pass mark is the college's    |
| Program milestone | 100 XP                                                                                   |
| Certificate       | 500 XP                                                                                   |
| Daily cap         | 300 XP of item + assessment XP per college-local day; above it the row is written with 0 |

A badge is a row: a metric (total XP, items, assessments passed, milestones, certificates, longest streak) and a threshold. A college without
badges gets a starting set it can rename, re-threshold or archive. A badge once reached stays.

### Streaks

Consecutive **college-local** days with a ledger row. **Grace rule:** one missed day is forgiven when no other missed day was forgiven in the 7
days before it; two missed days in a row end the run. Whether a run is still alive is decided when it is read (`streak_current`), from the
instant passed in.

## Leaderboards

Rows built by the `leaderboards.refresh` job, never a live sum. A change leaves an append-only **mark**; the run takes the board's advisory
lock, deletes the marks it saw, then reads and rebuilds. Weekly (Monday to Sunday, college time) and all-time. Ties: more XP, then who reached
it earlier, then id. Pages are keyset by rank. Scope is one batch or one program of one college.

**Names are opt-in.** Without a choice a learner is an anonymous rank, for staff too; the learner always sees their own position. Names come
from `lms.member_identity`. The first 101 rows are cached per instance for 30 s and only while the board's version, read in the same request,
is unchanged: a rebuild, a changed name choice and an erasure all raise it.

## Placement tests and recommendations

A placement test is an ordinary assessment a program names. Its skill scores are made by the one scorer (`lms.skill_evidence`, with an
optional item filter) in the skill rollup. Recommendations are rules over data: weak skills (below the skill's minimum or the college's
target), content tagged with them (new tag kind `content_item`), unlock rules, other programs. No model, no ranking of people. Computed on
read, cached 30 s per learner and program, dropped when the skill rollup or the rules change.

## Program numbers

`program_stats`, `program_item_stats`, `program_skill_stats`, rebuilt whole per scope (a batch, or the program) by `cohorts.refresh` when older
than 15 minutes: running it twice changes nothing, an interrupted run resumes. Every answer carries `asOf`. **Below 5 learners only the head
count is returned**; a skill row also needs 5 learners with evidence. Administrators see the college; a trainer sees the batches they train.

## Members who stop being active, and tenant keys (migration 0096)

- A member whose membership is not `active` is filtered out of every board read (the cached head included), has no recommendations, and is not
  counted in program head counts. No cache or rebuild has to happen first. Ranks keep a gap until the status change's rebuild mark is processed.
- A program rollup remembers whom it counted (`program_stats.member_ids`). When one of them is no longer active the head count is the current
  one and the numbers are withheld (`updating: true`) until the next run, which takes such scopes first. A trigger that edits the numbers or the
  board versions during the removal was rejected: it would lock rows a running rebuild holds and could deadlock with it.
- Every reference of the Part C tables has a composite `(tenant_id, ...)` foreign key. A board id is a batch or a program, so two generated
  columns carry the keys. The XP ledger restricts the delete of what it refers to; queues and derived rows cascade.
- `xp_ledger.source_id` and `xp_events.source_id` have no key: they point at an item, an assessment, a stage or a program by `source_type`.

## Consequences and limits

- XP appears after the next worker pass (`REWARDS_REFRESH_SECONDS`, 60), not at the moment of completion.
- Past completions are **not** backfilled: XP starts with this release.
- No clawback: a regrade that turns a pass into a fail keeps the XP.
- A new or changed badge applies at the learner's next award, or after `rewards:rebuild`.
- Recommendations can lag an item completion by up to 30 s.
- A forged progress claim earns what the progress rules let it earn (ADR 0016), bounded by the daily cap.
- A completion rate in a small group above the minimum can still narrow down who has not finished (5 of 6).
- The caches are per API instance.
