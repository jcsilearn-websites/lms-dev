# ADR 0032: AI Skills Lab, part 1 (module foundation, LLM guardrails, the LLM Lab)

Status: accepted (part 1 of 4). Date: 2026-12-09.

## Decisions

- **One module, `ailab`**, four domains over four parts, sub-folders per domain (`llm/` now; `prompt/`, `data/`, `security/` later). dependency-cruiser allows it: the sub-folders are inside the module and only `index.ts` is public. Tables are prefixed `ailab_`.
- **The provider is an interface** (`core/llm`): `gemini` (plain `fetch`, key in `x-goog-api-key`, never in a URL or log, no SDK) and `mock` (deterministic, scriptable). The model name has no default: guessing one would silently pin a model that may be retired.
- **ONE gateway** (`ailab.gateway.ts`) is the only way any feature calls a model: per-member burst limit; transaction 1 (gate: active member, college switch, cache lookup, budget reservation in ONE `INSERT ... ON CONFLICT DO UPDATE ... WHERE calls < cap RETURNING`); the guarded call holds NO database connection; transaction 2 (cache put, call log, usage month, kept question). A failure after the reservation refunds it. A cache hit costs no budget. Parts 2-4 call the gateway, never the provider.
- **The guard** (`core/llm/guard.ts`) is built on `core/resilience`: timeout, at most 2 retries with exponential backoff and jitter on 429 / 5xx / network only, a circuit breaker, a semaphore with a bounded queue (fail fast). The user sees only `ailab_llm_unavailable` / `ailab_budget_exceeded`; provider text and prompts never leave the server. Readiness does not depend on the model.
- **Budget** in PostgreSQL, college-local day (`lms.local_day`), per member and per college, caps in `tenant_settings` key `ailab` (off by default). Concurrency is decided by the single statement, not by a read-then-write (test: 50 concurrent, cap 10, exactly 10).
- **Cache** in PostgreSQL, tenant-scoped, key = sha256(tenant, model, temperature, system, user). The RAG prompt contains the retrieved text, so an edited document makes a different key by construction.
- **RAG**: dependency-free BM25 behind a `Retriever` interface (a vector retriever is a later drop-in); sentence-aware chunker; hit = the expected snippet (normalised) occurs in one of the top-k chunks, an exact integer count; the leaderboard compares fractions exactly. Indexes are kept in a per-process LRU keyed by corpus version (a trigger bumps the version on any change). Hidden test questions never leave the server: the serialiser has no field for them.
- **Untrusted text**: documents are inside a delimited block of the USER turn, the closing tag is defanged, the system prompt says the block is data; model output is returned as a JSON string and rendered as text by the SPA.
- **Privacy**: see `docs/data-retention.md`; export and erasure cover the lab, and the erasure core was replaced by a self-checking migration.

## Consequences / known limits

- Every lab route pays one extra gate statement (round trips are pinned in `test/query-budget.ailab.test.ts`, with the reason).
- The in-process LRU and the burst limiter are per instance. Evaluating a full 100 x 50,000-character corpus is CPU work on the event loop (about 0.2-0.7 s measured, `pnpm --filter @lms/backend run bench:ailab`); the index is cached, so only a change or new parameters pay it.
- Monthly usage is recorded in `ailab_usage_months`; it is NOT yet part of `usage_snapshots` / the platform usage page (needs a change to the frozen-month functions: open item).
- Prompt-injection defence reduces, not removes, the risk; the model's answer is never trusted for anything but display.
