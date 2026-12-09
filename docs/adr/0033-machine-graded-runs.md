# ADR 0033: Machine-graded runs on the job queue (AI Skills Lab part 2, the Prompt Arena)

Status: accepted (part 2 of 4). Date: 2026-12-09.

## Context

A Prompt Arena run asks a model once per test case (6 by default). That is seconds to tens of seconds and costs budget. It must be fair (one run at a time, no free retries), safe to repeat (a double click, a retry, a killed worker) and honest about cost (no charge for a call the learner did not get).

## Decisions

- **Asynchronous on the existing queue.** `POST .../runs` answers 202 after writing the run, its cases and the job `ailab.prompt_run` in ONE transaction; the browser polls `GET .../runs/:id` (1 s growing to 3 s, ETag / 304, only while the tab is visible). A request that holds a connection for 30 s would exhaust the pool under a class-wide exercise, and a browser timeout would not stop the cost. There is no second queue and no second model path: the worker calls `gateway.runReserved`, which is Part 1's cache, guard and call log without the burst limit and without its own reservation.
- **Reserve N, refund exactly once.** The start statement reserves all N calls atomically (`INSERT ... ON CONFLICT DO UPDATE ... WHERE calls + N <= cap` for the member and for the college); a refused cap rolls the whole transaction back. The day of the reservation is stored on the run (`budget_day`), so a refund after midnight goes to the right day. A case's refund (cache hit or infrastructure failure) is in the SAME statement that flips the case from `running` to its final status, and that statement touches the case only while it is not final: a retried job, a second worker or the sweeper cannot refund the same case twice or charge it again.
- **Lock order** (every path): challenge row (`FOR SHARE` for a run start, `FOR NO KEY UPDATE` for a staff edit) -> run row -> run_cases rows -> the member's budget row -> the college's budget row. `finishCase` touches the run row BEFORE the case row, which is the order the sweeper and the aggregate use, so no two paths take the two rows in opposite orders.
- **One active run per member** is a partial unique index (`status IN ('queued','running')`), idempotency is `UNIQUE (tenant, membership, request_key)`; on a unique violation the service re-reads and answers the existing run (once). The cooldown (8 s per member and challenge) is a read inside the transaction that holds the challenge lock.
- **Resume rules.** A job picks the run up from whatever state it is in: cases already `done` are not asked again, cases left `running` by a dead worker are asked again (their reservation is still held, they were never refunded or settled), and the final aggregate is one statement that only runs when no case is open. The job lease means a dead worker's job is re-claimed; the sweeper fails a run that nobody has touched for 5 minutes (`touched_at`) and refunds the calls of its unsettled cases.
- **Score in integers**: `floor((200 * passed * min(target, estimate) + total * estimate) / (2 * total * estimate))`, which is `round(100 * passed / total * min(1, target / estimate))` with half up; the TypeScript `promptScore` and the SQL in `finishRun` are the same expression and the API test compares the stored score of real runs with `promptScore` for several passed counts and lengths. The estimate is `ceil(characters / 4)` and is labelled an estimate everywhere.
- **Checkers are plain code over a closed shape.** Staff write values, never patterns: `json_fields`, `exact`, `contains_all`, `not_contains`. Text is folded (NFKC, lower case, collapsed spaces); numbers compare by value; secret leaks are looked for in plain, spaced, base64 and hex forms (`leakedForms`). A linear-time redaction removes the secret from anything stored or shown.
- **Hidden data is never selected, not filtered afterwards**: a SQL `CASE` returns a case's input, expected value and output only for a visible case or a staff reference run. The sentinel test greps every learner response for the hidden words.
- **Locked once used**: triggers make cases and rules read-only once a real run exists, and clear reference runs when a challenge is edited.

## Consequences / limits

- A six-case run is about 84 statements in the worker (about 14 a case, mostly the gateway's cache probe, call log and usage row): pinned in `test/query-budget.ailab.prompt.test.ts`. Fusing them is possible later; the request path is 7.
- The model is not validated: a case a good prompt cannot pass is a staff content problem, found with "Try a reference prompt" on the real model.
- A learner cannot see why a hidden case failed; that is the point, and the price.
- The estimate of tokens is characters / 4, not the provider's tokenizer.
