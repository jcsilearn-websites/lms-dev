# AI Skills Lab (step 16)

Part 1 of 4: the foundation (module, LLM guard, budget, cache, privacy) and the LLM Lab (RAG Lab and Sampling Lab). Later parts: Prompt Arena, Data Challenges (Power BI), Security Lab. Reasoning: `docs/adr/0032-ailab.md`; retention: `docs/data-retention.md`.

## What exists

- **RAG Lab**: a learner picks chunk size (200-1500), overlap (0-300, below the chunk size) and top-k (1-10) and presses Evaluate: no model is called; the score is `hits / total` of the college's test questions (hit = the expected snippet is in a retrieved chunk). Only the questions marked visible are shown (with chunk previews); hidden ones count in the score and are never sent. "Try it" asks a question: retrieve, then one guarded model call that answers only from numbered chunks with `[n]` citations, or "Not found in the documents." A leaderboard shows each member's best run (names only for members who chose to show theirs; otherwise "Learner n").
- **Sampling Lab**: one prompt, temperature, 1-3 runs, with the provider's token counts. Each run costs a call. Not cached.
- **Staff** (`ailab.manage`): collections, documents (paste or `.txt` / `.md` upload, 50,000 characters, 100 per collection), test questions, the college switch and caps.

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
