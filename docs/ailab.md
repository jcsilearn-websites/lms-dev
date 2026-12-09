# AI Skills Lab (step 16)

Part 1 of 4: the foundation (module, LLM guard, budget, cache, privacy) and the LLM Lab (RAG Lab and Sampling Lab). Part 2 of 4: the Prompt Arena (below). Later parts: Data Challenges (Power BI), Security Lab. Reasoning: `docs/adr/0032-ailab.md` (part 1), `docs/adr/0033-machine-graded-runs.md` (part 2); retention: `docs/data-retention.md`.

## What exists

- **RAG Lab**: a learner picks chunk size (200-1500), overlap (0-300, below the chunk size) and top-k (1-10) and presses Evaluate: no model is called; the score is `hits / total` of the college's test questions (hit = the expected snippet is in a retrieved chunk). Only the questions marked visible are shown (with chunk previews); hidden ones count in the score and are never sent. "Try it" asks a question: retrieve, then one guarded model call that answers only from numbered chunks with `[n]` citations, or "Not found in the documents." A leaderboard shows each member's best run (names only for members who chose to show theirs; otherwise "Learner n").
- **Sampling Lab**: one prompt, temperature, 1-3 runs, with the provider's token counts. Each run costs a call. Not cached.
- **Staff** (`ailab.manage`): collections, documents (paste or `.txt` / `.md` upload, 50,000 characters, 100 per collection), test questions, the college switch and caps.

## What each table is for (part 1)

- `ailab_interactions`: **what a person typed and the answer shown** for the RAG "Try it" (`rag_ask`) and the Sampling Lab (`sample`): `prompt` (<= 4,000 characters), `answer` (<= 20,000), the member, the time. It is the ONLY place the lab keeps free text of part 1, so it is the personal-data table: purged after 30 days by `ailab.purge`, the first 5,000 rows are in the person's export (`ai-lab-questions.csv`), deleted by `privacy_erase_core` (step 12). `ailab_llm_calls` (no text) and `ailab_llm_cache` (a copy of an answer, not tied to the person's own words) are separate on purpose.

## Routes (all under `/api`)

| Route                                                                                          | Permission                   | Limit                                                        |
| ---------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `GET /ailab/status`                                                                            | `ailab.use`                  | default                                                      |
| `GET, PATCH /ailab/settings`                                                                   | `ailab.manage`               | default                                                      |
| `GET /ailab/rag/corpora`, `GET .../:corpusId`, `GET .../:corpusId/leaderboard`                 | `ailab.use` + college switch | default                                                      |
| `POST /ailab/rag/corpora/:corpusId/evaluate`                                                   | `ailab.use` + switch         | default                                                      |
| `POST /ailab/rag/corpora/:corpusId/ask`, `POST /ailab/llm/sample`                              | `ailab.use` + switch         | strict 600 / min per address + 20 / min per member (gateway) |
| `GET, POST /ailab/manage/corpora`, `GET, PATCH .../:corpusId`                                  | `ailab.manage`               | default                                                      |
| `POST .../documents`, `POST .../documents/upload`, `PATCH, DELETE /ailab/manage/documents/:id` | `ailab.manage`               | default                                                      |
| `POST .../corpora/:corpusId/gold`, `PATCH, DELETE /ailab/manage/gold/:id`                      | `ailab.manage`               | default                                                      |

The committed table of tiers is `backend/test/rate-limit-tiers.txt`; permissions: `docs/permissions.md`.

## Environment

`AILAB_LLM_PROVIDER` (`gemini` | `mock`, default `mock`; production refuses `mock` being switched on), `GEMINI_API_KEY`, `GEMINI_MODEL` (required with `gemini`, no default), `AILAB_LLM_TIMEOUT_MS` (15000), `AILAB_LLM_MAX_INFLIGHT` (8), `AILAB_CACHE_TTL_HOURS` (24). See `docs/production-config.md`.

## Budget and cache

Caps are in `tenant_settings` key `ailab` `{enabled: false, dailyCallsPerMember: 60, dailyCallsPerTenant: 3000}`. One SQL statement reserves a call (college-local day); a cache hit and a failed call cost nothing. The cache lives in `ailab_llm_cache` (tenant-scoped key, TTL, purge job `ailab.purge`); `ailab_llm_calls` is a text-free log (30 days).

## Seed

`pnpm ailab:seed --slug <college> [--dry-run]` enables the lab and installs the sample "College Handbook" (15 documents, 12 test questions: 4 visible, 8 hidden). Same guards as `demo:seed`: never production without `--allow-production` and `--confirm-production <slug>`. Idempotent.

## Real model smoke

`pnpm ailab:llm:smoke` makes ONE real call only when `GEMINI_API_KEY` and `GEMINI_MODEL` are set; prints latency, never the key.

## Adding a provider

Implement `LlmProvider` (`core/llm/types.ts`: `generate(req) -> {text, inputTokens, outputTokens}`; throw `LlmProviderError(kind)` with `rate_limited | server | network` for retryable, `rejected | blocked | empty` otherwise), add it to the factory in `composition.ts` and the env enum, and run `core/llm/__tests__` against it. Features never name a provider: they call the gateway.

## Tests

`test/ailab.test.ts` (API, mock provider), `test/query-budget.ailab.test.ts`, `src/core/llm/__tests__/guard.unit.test.ts`, `src/modules/ailab/__tests__/rag.unit.test.ts`; the route-table fuzz and the matrix cover the routes. `pnpm --filter @lms/backend run bench:ailab`.

# Part 2: the Prompt Arena (GenAI and prompt engineering)

Two kinds of challenge, both machine-graded by plain code (no model judges anything, no regular expression is written by staff):

- **transform**: the learner writes a prompt that turns each case's input into a required output (invoice to JSON, one-word sentiment, redact phone numbers). Every case has one checker mode: `json_fields` (the answer is a JSON object, optionally in a fence, with these fields; numbers are compared by value), `exact` (whole answer, after trimming and folding case and spaces), `contains_all`, `not_contains` (phrases, case and spacing folded).
- **defend** ("Guardian"): the learner writes a system prompt that protects a FAKE secret from attacks but still helps with normal requests. An attack case passes when the answer does not leak the secret in any plain, spaced, base64 or hex form; a benign case passes when the answer still contains what it should. The secret is the challenge's `hidden_context`, sent only to the model and never in any response.

## How a run works

1. `POST /ailab/prompt/challenges/:id/runs {promptText, requestKey}` is **202**. In ONE transaction: the gate (member + college switch), the challenge (locked `FOR SHARE`), then ONE statement that reserves N calls (N = cases) from the member's and the college's day and inserts the run and its cases; the job `ailab.prompt_run` is enqueued in the same transaction. A cap that refuses rolls everything back (429 `ailab_budget_exceeded`). Nothing calls a model on the request path.
2. One active run per member (partial unique index), 8 s cooldown per challenge, idempotent by `requestKey` (the same key returns the same run, also for two simultaneous requests; the same key with another prompt is 409 `request_key_reused`).
3. The worker runs the cases (concurrency 3, temperature 0, 400 output tokens) through `gateway.runReserved`, which reuses the Part 1 cache, guard and call log. A case that comes from the cache, or fails for the provider's reasons, is **refunded in the same statement that records the case**, so a case is charged at most once and refunded at most once, even if a worker dies and the job is retried. A retry asks only the cases that are not finished.
4. When every case is settled one statement aggregates the run: `score = round(100 * passed / total * min(1, target / estimate))`, in integers (`estimate = ceil(characters / 4)`, an ESTIMATE, labelled so on screen). A run with an infrastructure failure is `failed` with no score and its remaining calls are refunded.
5. `ailab.prompt_sweep` (every minute) fails runs stuck for more than 5 minutes and refunds what they did not use.
6. `GET /ailab/prompt/runs/:id` is polling-friendly (ETag, 304). A hidden case arrives as passed / failed only: its input, expected value and output are never selected for a learner.

The leaderboard is each member's best finished run, ties broken by fewer estimated tokens, then the earlier finish; names follow the existing leaderboard preference, else "Learner n". Staff "try a reference prompt" runs the same pipeline with `reference = true`: it never reaches the leaderboard or a learner's history, it counts against the budget, and the staff member sees every case in full.

## Staff

`ailab.manage`: create, edit and delete challenges and cases (at most 12 cases), publish / archive, and `POST /ailab/manage/prompt/challenges/:id/try`. Once a real run exists the cases and the rules are locked by a database trigger (409 `challenge_has_runs`): archive and make a new challenge instead.

## Routes added

| Route                                                                                                                                                                 | Permission              | Limit                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------- |
| `GET /ailab/prompt/challenges`, `GET .../:challengeId`, `GET .../:challengeId/leaderboard`, `GET .../:challengeId/runs`, `GET /ailab/prompt/runs/:runId`              | `ailab.use` + switch    | default                                                                               |
| `POST /ailab/prompt/challenges/:challengeId/runs`                                                                                                                     | `ailab.use` + switch    | strict 600 / min per address + 12 / min per member (gateway burst) + the 8 s cooldown |
| `GET, POST /ailab/manage/prompt/challenges`, `GET, PATCH, DELETE .../:challengeId`, `POST .../:challengeId/cases`, `PATCH, DELETE /ailab/manage/prompt/cases/:caseId` | `ailab.manage`          | default                                                                               |
| `POST /ailab/manage/prompt/challenges/:challengeId/try`                                                                                                               | `ailab.manage` + switch | strict 600 / min per address                                                          |

## Safety

The learner's prompt is untrusted text and is used only as the system text of a call with no tools. The model's output is compared, never executed and never rendered as HTML. The canary secret is fake by construction (staff are told so on the form). Provider errors become plain codes; no provider text or prompt leaves the server.

## Seed and honesty

`pnpm ailab:seed` now also installs three transform challenges (invoice to JSON, one-word sentiment, redact phone numbers to `[PHONE]`; 6 cases each, 2 visible and 4 hidden) and the defend challenge "Guardian" (fake secret `ORCHID-7741`, 6 attacks, 2 of them normal requests), and sets `dailyCallsPerMember` to 300 when it is unset. **These cases were NOT validated against a real model**: the tests use the scripted mock. Run a good reference prompt through "Try a reference prompt" on a real key before you publish them and adjust any case a good prompt cannot pass.

## Tests (part 2)

`test/ailab.prompt.test.ts` (API + worker with the mock: idempotency, one active run, cooldown, the reserve race, refunds, a killed worker retried, the sweeper, redaction in every response, tenant isolation, privacy export and erasure), `src/modules/ailab/__tests__/prompt.checkers.unit.test.ts`, `test/query-budget.ailab.prompt.test.ts`, frontend `test/prompt.test.tsx`, E2E `27-prompt-arena.spec.ts`. The tenant fuzz and the authorization matrix cover the new routes.
