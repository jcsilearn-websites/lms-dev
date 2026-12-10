# ADR 0036: AI Skills Lab progress levels and the staff summary

Status: accepted (step 16, part 4b). Context: `docs/ailab.md`.

## Decision

1. **Derived, not stored.** A learner's lab level and the college summary are computed on read from the attempts, runs and flag guesses. No rollup table, no counters, no migration. At 5,000 members x 4 domains the summary costs about 250 ms of database time (`bench:ailab-progress`), the learner's page about 6 ms. A stored rollup would add change marks and a refresh job for a page that is opened rarely.
2. **One rule, written once in code.** `levelOf` (backend/src/modules/ailab/progress/levels.ts) decides the level from four counts; SQL only counts. The thresholds are named constants (`PROGRESS_RULES`: 60, 80, 2 challenges, summary minimum 5), also sent to the client so the screen never hard-codes them.
3. **Integer rounding once**: the RAG percentage is `(200 * hits + total) / (2 * total)` in SQL and TypeScript alike, so the two can never differ by a rounding rule.
4. **A LAB level, not a certificate.** It says what a learner did in the lab. It is not tied to a program, a skill score or the certificate module, and the words on screen say so.
5. **Privacy of the summary.** The statement returns grouped combinations (domain, attempted, count at 60, count at 80, sum, number of members), never a member id; a domain with fewer than 5 attempted members returns only the head count (the program-numbers rule `COHORT_MINIMUM`); only active memberships count. No name appears anywhere. A test greps every response for the names and ids of other members.
6. **College level only.** A batch filter would need the training batches' members inside the lab's queries. Not cheap and not asked for; the page states the limit.
7. **The security domain respects the rules gate**: attempts count only for a member who accepted the current rules version, so a learner who has not accepted sees "Accept the rules to start" rather than a level built from rows they cannot reach.

## Planner lesson

The first version of the security branches joined the acknowledgement table per attempt row (1.1 s at 5,000 members, then 8 s in a worse variant). Aggregating the attempts first and probing the acknowledgement once per (challenge, member) with `CROSS JOIN LATERAL ... OFFSET 0` brought it to 269 ms. Same rule as every other statement of this codebase: aggregate first, probe by unique key.

## Consequences

Nothing new to keep consistent; an erased member's rows are already removed by the erasure core, so they drop out of the figures. The levels change the moment the underlying rows change. Demo data (`--demo-activity`) goes through the same path as real attempts, which is why it is useful as a check of the whole screen.
