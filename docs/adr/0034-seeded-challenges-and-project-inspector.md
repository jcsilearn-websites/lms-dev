# ADR 0034: Seeded challenges and the project inspector

Status: accepted (step 16, part 3). Builds on ADR 0032 (the lab) and 0033 (machine-graded runs).

## Context

The Power BI & Data Analytics domain needs two things the first two parts did not: practice data that is **different for every learner** (so answers cannot be shared) with answers the server can grade exactly, and a way to look at the **project file** a learner builds in Power BI Desktop without running Power BI and without keeping the file.

## Decisions

1. **Datasets are derived, never stored.** `seed = HMAC-SHA256(AILAB_SEED_SECRET, tenantId | memberId | challengeKey | seedVersion)` feeds sfc32; `fork(label)` gives independent streams. The same member always gets the same bytes (so downloads are repeatable, with a deterministic ETag), another member or another college different ones, and nothing about the data is in the database: a leak of the database does not give anyone another learner's data or answers. Costs: the data is generated per request (a few milliseconds; measured in `seeded.unit.test.ts`) and the answer key is recomputed (cached in an in-process LRU, a pure optimisation). The secret is a production requirement; **rotating it changes every learner's data**, so a rotation is done between courses and attempts record `definition_version` and `seed_version`.
2. **Expected values are computed from the CSV text**, by code that re-parses the generated files (as a learner's tool would), with money as integer minor units and BigInt, not from the generator's internal records. A bug in the generator and a bug in the key would have to agree to go unnoticed. The unit tests compare the key with an independent reference parser, check that every data-quality issue is present, and pin a golden digest: a generator change that is not a version bump fails.
3. **The cap and idempotency live in one SQL statement** (`INSERT ... ON CONFLICT DO UPDATE ... WHERE used < cap RETURNING` on a counter row, with the attempt inserted in the same statement and a unique `(tenant, membership, request_key)`); a twin request with the same key loses on the unique key, rolls back, and the service retries once and answers the first one as `replayed`. No read-then-write window exists: 20 concurrent attempts record exactly the cap.
4. **A learner is told correct / not correct, never a value**, and the reference DAX only after a perfect attempt. Grading is plain code (exact decimals; tolerance 0.5 % relative or 0.01 absolute for money, AOV and growth; counts and the region exact). Staff can look at one member's expected answers; that lookup is audited with ids only.
5. **The inspector reads a ZIP with our own small reader** (`zip-reader.ts`, about 125 lines: end-of-central-directory, central directory, `inflateRaw` with a hard output limit) instead of a library. The reasons: every limit (entries, declared and real uncompressed size, nesting, names, truncation) is checked where the data is read, a lying directory stops at its claimed size, nothing is written to disk, and the dependency policy is not touched. Only entries the parsers ask for are inflated. The event loop is yielded to between entries.
6. **The file is never stored**: the SHA-256 (to recognise a repeat) and a report of at most 20 KB are. The report holds measure names and DAX, which are the learner's work, so it is in the export, the erasure core (step 14) and a 30-day purge.
7. **The rubric is structure only and deterministic**: 100 points over model, measures and report, every line with a plain "how to fix". A project whose layout cannot be read gets a reason and no score: a wrong low score would punish a learner for our parser's gap.
8. **The mock LLM provider fails closed** in production and on Cloud Run: an "unavailable" provider takes its place, so a missing `AILAB_LLM_PROVIDER` can never serve canned answers to learners. The seeded challenges do not use the model.

## What is not verified

No `.pbip` saved by Power BI Desktop was available. TMDL, PBIR and TMSL are read as documented by Microsoft; the fixtures are hand-written. Where the documentation is silent we assumed: a relationship with no `isActive` is active, no cardinality is many-to-one, no cross-filter direction is single. The PBIR `visual.visualType` location and the legacy `report.json` shape (`sections[].visualContainers[].config` as a JSON string with `singleVisual.visualType`) are the least certain. **First action before launch: save a real project from the Desktop version the learners use and run it through the Project check.**

## Consequences

- A new seeded challenge is one file in `seeded/` plus a registry line (and a version bump when its generator changes); Part 4's Security Lab uses the same engine.
- The learner's typed answers and the project report are personal data and have their rows in `docs/data-retention.md`.
- The generator, the key and the inspector are tested without a database or Power BI; the API, cap race, privacy and budgets are tested against PostgreSQL.
