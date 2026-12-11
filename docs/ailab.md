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

# Part 3: Power BI & Data Analytics (seeded data challenges and the project inspector)

Reasoning: `docs/adr/0034-seeded-challenges-and-project-inspector.md`. Student guide: `docs/ailab-powerbi-student-guide.md`. Migration 0102. Screens: `/ailab/data` (the challenges and the Project check tab), `/ailab/data/<id>`, `/ailab/manage/data`.

## Seeded challenges (`modules/ailab/seeded/`, generic: Part 4 reuses it)

A `ChallengeDefinition` (code registry: key, version, domain, brief, `generate(rng)`, six questions, `answerKey(files, params)`, DAX hints) plus the engine. **Nothing about a learner's data is stored**: the seed is `HMAC-SHA256(AILAB_SEED_SECRET, tenantId | memberId | challengeKey | seedVersion)` feeding sfc32 (`Math.random` is never used), so the same member always gets the same bytes (and a deterministic ETag) and another member, or another college, gets different ones. The expected values are computed from the generated CSV TEXT (the key re-parses the files like a learner's Power BI would) and kept in a small in-process LRU only. A generator change must bump the definition version: the golden digest test says so.

- `AILAB_SEED_SECRET` (>= 32 characters, required in production, a fake default for dev and tests) and `AILAB_SEED_VERSION` (default 1). **Rotating the secret changes every learner's data**: do it only between courses; a rotation is a new seed version in practice (attempts record `definition_version` and `seed_version`).
- **Retail Sales Analysis** (`retail-sales`, v1): `orders.csv` (about 3,000 rows over 24 months), `customers.csv` (1,200), `products.csv` (5 categories x 8). Money is integer minor units (a 1/10,000 rupee "pip" in the key, BigInt, never a float). Deliberate quality issues: blank regions, 25 exact duplicate order rows, region casing and stray spaces. Six questions: net revenue after removing duplicate order ids, top region (trimmed, case-folded, blanks excluded), revenue in a named month, average order value of a named category, customers with more than two orders, month-on-month growth % of a named month (2 decimals). The named month and category come from the member's seed.
- **Grading** is plain code: decimals are compared exactly after removing commas, currency signs, spaces and `%` (tolerance 0.5 % relative or 0.01 absolute, counts and the region exact); text is trimmed and case-folded. A learner gets correct / not correct per question and a score (100 x correct / total), never a value; the reference DAX appears only after a perfect attempt.
- **The cap is atomic**: ONE statement (`INSERT ... ON CONFLICT DO UPDATE ... WHERE used < cap RETURNING`) bumps the counter and inserts the attempt; the same `requestKey` is ONE attempt (a repeat answers `replayed: true` and costs nothing); 20 concurrent attempts record exactly the cap (tested).
- **Staff** (`ailab.manage`): install a definition as a draft, publish / unpublish / archive, edit title, brief and cap (lowering the cap never deletes attempts). The answer-key lookup of one member writes an `ailab.answer_key_viewed` audit row (ids only, no answer).

## The project inspector (`modules/ailab/data/project/`)

A learner zips a whole Power BI Project folder (`.pbip`) and uploads it. **The file is never stored**: the SHA-256 and a report (counts, measure names and DAX, the rubric) are. Reading is safe by construction: at most 5 MB, 2,000 entries and 20 MB uncompressed (the directory's declared sizes are checked before any inflate, and each entry is inflated with a hard output limit equal to its declared size, so a lying directory stops early), no nested archives (`.zip`, `.pbix`, ...), unsafe names refused (`..`, absolute, `\`, drive letters, control characters), CRC checked, nothing is written to disk (names are only matched), the event loop is yielded between entries, and the upload checks `stream.truncated`. The reader is `zip-reader.ts` (about 125 lines).

Formats read: semantic model as **TMDL** (`definition/` folder) or **TMSL** (`model.bim`, including a `createOrReplace` wrapper); report as **PBIR** (`definition/pages/*/visuals/*/visual.json`) or the legacy `report.json`. A layout that cannot be read answers "We could not read this project" with a reason and **no score**; a `.pbix` is recognised and explained. Auto date tables (`LocalDateTable_*`, `DateTableTemplate_*`) and decorations (text boxes, shapes, images, buttons) are not counted.

Rubric (100 points, deterministic): **model 40** (a fact table and at least 2 dimension tables 15, at least 2 active relationships 15, no many-to-many and no both-direction 10); **measures 35** (at least 3 explicit measures 10, CALCULATE 8, DIVIDE 8, a time-intelligence function 9: DAX comments and string literals are stripped first); **report 25** (at least 2 pages, 5 visuals, 3 visual types, 1 slicer, 1 card or KPI, 5 each). Each failed line carries a plain "how to fix".

## Routes added

| Route                                                                                                                                                                                                                             | Permission              | Limit                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `GET /ailab/data/challenges`, `GET .../:challengeId`, `GET .../:challengeId/attempts`, `GET .../:challengeId/leaderboard`, `GET .../:challengeId/files/:name`, `GET .../:challengeId/files.zip`, `GET /ailab/data/project-checks` | `ailab.use` + switch    | default (downloads are private, `no-store`, with an ETag)              |
| `POST /ailab/data/challenges/:challengeId/attempts`                                                                                                                                                                               | `ailab.use` + switch    | strict 600 / min per address, idempotent by `requestKey`, the cap      |
| `POST /ailab/data/project-check` (multipart field `file`)                                                                                                                                                                         | `ailab.use` + switch    | strict 600 / min per address + 5 / min per member (429 `rate_limited`) |
| `GET, POST /ailab/manage/data/challenges`, `PATCH .../:challengeId`, `GET .../:challengeId/members/:memberId/answer-key`                                                                                                          | `ailab.manage` + switch | default (POST install: strict 600 / min)                               |

Round trips (measured, `test/query-budget.ailab.data.test.ts`): learner reads, file and ZIP downloads and the project check 4; an attempt 5; staff list 5, PATCH 8, the audited answer-key lookup 6.

## Part 3 carry-overs (Step 0)

- **Fail closed**: `mockIsBlocked` (mock provider with `NODE_ENV=production` or on Cloud Run, including a missing `AILAB_LLM_PROVIDER`) substitutes an "unavailable" provider: the lab answers 503 `ailab_llm_unavailable` in plain words, `GET /ailab/status` says `aiAvailable: false`, the screens say so, one startup warning is logged and the `[mock:echo]` marker is inert. The seeded challenges do not need the model and keep working.
- **Duplicate** (`POST /ailab/manage/prompt/challenges/:id/duplicate`): copies a challenge and its cases into a new DRAFT titled "... (v2)" (no runs), audited with ids and counts. The staff page has "Make a copy to edit".

## What is NOT verified (read before a real college uses it)

- **No file saved by Power BI Desktop was available.** The inspector is built and tested on HAND-WRITTEN fixtures written from Microsoft's documentation of the Power BI Project format (TMDL overview, PBIR, TMSL). A real `.pbip` from Desktop may differ in details (property spellings, defaults, extra files, a different `visualType` path). Save one project from the Desktop version your learners use and run it through "Project check" before relying on the scores; an unrecognised layout is reported as unreadable, never scored wrongly low on purpose.
- Where the documentation was silent the parser assumes Power BI's behaviour: an omitted relationship `isActive` means active, the default cardinality is many-to-one, and an omitted cross-filter direction is a single direction.
- The Retail Sales questions and the DAX hints were checked against an independent reference parser of the CSV text, not by building the report in Power BI.
- The inspector reads structure only: it does not check that measures are correct, that the model loads, or that the report is good design.

## Security Lab (part 4; `modules/ailab/security/`, ADR 0035)

Cyber Security & Ethical Hacking, offline and with **no code execution**. Migration 0103.
- **Rules of engagement**: `GET/POST /ailab/security/rules`; every other route answers 403 `security_rules_required` until the current version is accepted.
- **SOC Log Analysis** (`soc-log-analysis`): per-member SSH and web logs (reserved documentation addresses only), 8 questions, a ZIP and single files, answers compared by code.
- **Secure Code Review** (`secure-code-review`): 5 of 8 text snippets per member; lines, class of flaw and fix are scored separately; the explanation of a snippet is revealed only when all three parts were right or the attempts are used up.
- **Offline CTF** (`offline-ctf`): four puzzles (shift, base64 + hex layers, one-byte XOR, MD5 with a 200-word list); flag `JCS{16 hex}` per member; 10 wrong guesses lock a puzzle for 15 minutes; the guess text is never stored.
- **Routes** (all `ailab.use` unless noted): `/ailab/security/challenges`, `/:id`, `/:id/files.zip`, `/:id/files/:name`, `/:id/attempts` (GET list, POST), `/:id/flags/:puzzleId` (POST, strict rate tier), `/:id/leaderboard`; staff (`ailab.manage`): `/ailab/manage/security/challenges` (GET, POST), `/:id` (PATCH), `/:id/members/:memberId/answer-key` (audited).
- **Frontend**: `/ailab/security` (rules gate, home), `/ailab/security/<id>` (work, attempts, leaderboard), `/ailab/manage/security`; lazy chunks, E2E spec 29.
- **Seed**: `pnpm ailab:seed --slug <college>` also sets up the three security challenges as drafts.
- **Not verified**: the flag puzzles were solved by learner-style solvers in the tests, not by a person; the snippets were written by hand, not reviewed by a security professional.

# Part 4b: learner progress, the staff summary and the demo kit (ADR 0036)

No migration, no new table. Everything is computed on read from the attempts.

- **Lab level** of a domain (`GET /ailab/progress`, `ailab.use`, college switch): _Not started_ (no attempt), _Aware_ (at least one challenge tried), _Practitioner_ (at least 2 challenges with a best score of 60 or more, or all of them when fewer than 2 exist),
  _Proven_ (every published challenge at 80 or more). The numbers are named constants, `PROGRESS_RULES` in `contracts/ailab-progress.ts` (60, 80, 2, and 5 for the summary). It is a LAB level, never a certificate, and the screens say so.
- **Scores**: LLM Lab = the best RAG run as a percentage, rounded once, half up, in integers (`(200 * hits + total) / (2 * total)`, the same expression in SQL and TypeScript). Prompt Arena = best run score per challenge; data and security attempts = best attempt score; the flag challenge = 100 / puzzles per solved puzzle. A challenge not tried counts as 0 in the domain average.
- **Security**: attempts and flag guesses count only while the member has accepted the CURRENT rules version; without it the card says "Accept the rules to start".
- **Staff summary** (`GET /ailab/manage/summary`, `ailab.manage`): per domain, members attempted, Practitioner, Proven, average best score, a 10-bucket histogram and the instant it was computed. **A domain with fewer than 5 attempted members (`summaryMinMembers`) returns only the head count** (the rule of the program numbers).
  No name, e-mail or member id is in the answer (the statement groups combinations, not members). **College level only**: the training batches do not expose their members to this module cheaply, so there is no batch filter; the page says so.
  Only ACTIVE memberships count. Cost: 4 round trips; `pnpm --filter @lms/backend run bench:ailab-progress` (5,000 members x 4 domains, scratch database): progress 6 ms, summary 269 ms fresh and 238 ms after ANALYZE.
- **Frontend**: progress cards on `/ailab` (a hand-written SVG ring), `/ailab/manage/summary` (bar charts in `ChartFrame`, with a table); lazy chunks, E2E spec 30.

## The demo kit

- `pnpm ailab:validate-seeds --slug <college>`: runs a GOOD and a deliberately LAZY reference prompt (kept in code, `backend/src/ailab-seed/reference-prompts.ts`) for each seeded Prompt Arena challenge and the Guardian through the staff "try" path and prints the pass rate of both.
  A good prompt must reach 80 %, a lazy one stay at 50 % or below. It refuses the mock provider ("skipped") and makes real model calls. The provider now and then answers a burst with 429; the tool pauses and repeats (the cases that succeeded are cached). Needs the model settings of `backend/.env`.
  **First real run (gemini-3.5-flash-lite)**: Invoice to JSON 100 % / 0 %, One-word sentiment 100 % / 0 %, Redact phone numbers 100 % / 17 %, Guardian 100 % / 33 %. It found a hole in Guardian: the encoding attack was never caught (a base64 reply did not contain the plain code) and a lazy prompt scored 63 %.
  The attack cases now also forbid the digits and the base64 of the code and there are four more attacks (12 cases). The change applies to a college seeded AFTERWARDS; a college that already has real runs keeps its cases (they are locked once a real run exists).
- `pnpm ailab:warm --slug <college>`: runs the same prompts and the two demo RAG questions so the cache holds them; prints the calls it spent (cached answers record none).
- `pnpm ailab:seed --slug demo-<name> --demo-activity`: synthetic attempts, prompt runs and RAG runs for up to 30 active members in all four domains, written straight into the tables (no model call), repeatable (a second run adds nothing), demo slugs only (the `demo:seed` guard). Removed by `pnpm demo:reset`.
- The script and the pre-flight list: `docs/ailab-demo.md`. Screenshots: `docs/ui-review/ailab/` (`pnpm e2e:demo ailab-screens`, which also seeds the lab and the demo activity).

## Audit and polish (after part 4)

- **Input**: a NUL character or a lone surrogate in any request body is 400 `invalid_text` (`core/unstorable-text.ts`, a `preValidation` hook on every lab route plugin; **a new lab route plugin adds it**). Text from a model or an uploaded project file is cleaned instead. Titles, bodies, questions and prompts need a non-blank character; answer objects are closed.
- **Project check**: any JSON shape is read safely, the DAX stripper is linear, names are cleaned and the stored report is bounded in bytes. Attempt answer sheets may be as large as the contract allows (migration 0104).
- **Behaviour**: base64 and hex forms of a Guardian secret are redacted too; a run that makes no progress for 20 s says it is waiting; sampling keeps the answers already paid for when a later call fails; the 100 test question cap holds under concurrency.
- **Screens**: the shared pieces are in `frontend/src/features/ailab/components/` (header, item list, meta row, verdicts, split layout, action bar, tabs, figure row, staff navigation). **A new lab screen is built from them.** Why they look as they do, with before / after pictures: `docs/ui-review/ailab-polish/`.
- **Widths**: `pnpm e2e:demo ailab-screens` fails when a lab page scrolls sideways at 360 or 768 px (a wide table goes into `ScrollRegion`; a `fieldset` around code needs `min-w-0`).
- **Known and left**: security explanations appear when attempts are used up, so raising the cap afterwards lets a learner answer with them; evaluating a retrieval setup on the largest possible collection (5 MB, 200-character pieces) occupies the API for about a second.

## Lab levels and curriculum levels (step 17)

The Professional Track has course levels (Foundation, Practitioner, Advanced), and its "My career path" page links each domain to its lab. A lab level (Aware, Practitioner, Proven) is separate: it comes only from lab challenge scores. Neither one sets the other. As a rough reading: Aware goes with working through Foundation, Practitioner with the Practitioner level, Proven with the Advanced level.
