# ADR 0028: training programs, skills, unlock rules and certificates

Status: part A built (backend and API contracts only; no new screens). Builds on ADR 0013 (courses), 0017 / 0018 (assessments, assignments),
0019 (the exact calculation), 0021 (outbox, jobs) and 0026 (step-up).

## Context

JCS sells a structured training (for example four quarterly stages with a milestone test each and a final test) that a college runs for cohorts of
learners, and that ends in a certificate a third party can verify. The platform already has courses, offerings, participation, progress, assessments,
assignments and a gradebook; none of them knows a "programme", a skill, a prerequisite or a certificate.

## Names (decided for the owner)

`programs` and `batches` already mean the ACADEMIC structure of a college (B.Sc., the 2026 intake). The new concept is therefore named
**training program** everywhere in code and tables (`training_programs`, `training_stages`, `training_batches`, routes under `/training-programs`,
`/training-batches`). The words "program" / "batch" in this ADR mean the training ones.

## Decisions

### Programs, stages, batches (tenant data)

- A training program belongs to ONE college and points at concrete offerings: `training_stages` (ordered, unique position) link to offerings through
  `stage_offerings` (composite FKs, `ON DELETE RESTRICT`). A stage may name a milestone assessment (a content item of one of its offerings); the program names
  the final assessment. The check that an item belongs to the stage's offerings is done where the item is set (a row lock on the program, one statement).
- A **batch** is a cohort: name, start date, status (planned, running, closed), learners and trainers (`batch_learners`, `batch_trainers`). Enrolling a learner in
  a batch makes them a `learner` participant (`source = manual`) in EVERY offering of the program, trainers an `instructor` / `assistant`. One set-based
  function (`lms.program_apply`) does it for any set of members, and is called after a batch enrolment, after an offering is linked to a stage, and is
  idempotent. A member who is suspended or removed (an erased member is removed) is refused with a reason per person and nothing is written for them. Removing
  a learner from a batch closes their participations in offerings that no other active batch of theirs needs (`removed_reason = manual`).
- **What a removal closes** (migration 0083): `course_participants.by_program` is set on the participations `program_apply` creates or brings back, and removal from a batch closes only those. One that existed before, or that an
  administrator added or changed since, stays. A membership removal and restore keeps the mark.
- Idempotency: creating a program or a batch carries a `requestKey` (unique per college); the same key and caller returns the stored row, another caller is 409.
  Enrolment is idempotent by its natural key (batch, member).

### Skills and scores

- `skills` is per college. A platform default set (employability: communication, quantitative aptitude, logical reasoning, workplace skills, interview skills)
  is COPIED into a college on request (`POST /skills/defaults`, idempotent); colleges add their own. A skill is tagged to a question, to an assessment item (applies to
  its questions that carry no tag of their own) or to a rubric criterion, with an integer weight 1-100 (`skill_tags`).
- **Exact arithmetic**: evidence is points earned and points possible (numeric, exact for + and x). A learner's score in a skill is stored as TWO numbers,
  `num = sum(weight x earned)` and `den = sum(weight x possible)`; nothing is divided on write. A level / threshold test is a cross-multiplication
  (`num x 100 >= min_percent x den`), and a displayed percentage is rounded ONCE (`lms.round_frac`, half up, 2 decimals). No float anywhere.
- Evidence: for every assessment, the graded attempt with the highest percentage (the assessment's own scoring policy is NOT applied to skills: the skill measures
  the best demonstrated competence; ties go to the later attempt); for a rubric criterion, the points of the level chosen in the CURRENT grade (before any late
  penalty: lateness is not competence), the maximum being the best level of that criterion in the pinned rubric version. A dropped question counts neither side.
- **Reads never recompute**: `learner_skill_scores` is written by a rollup job (`skills.rollup`) from change marks that triggers write in the same transaction as the
  attempt or grade (`skill_dirty`), exactly like the analytics rollups. A test compares the rollup with an independent TypeScript computation (exact BigInt rationals).

### Unlock and completion rules

- `unlock_rules` on a module or an item (all rules of a target must hold): `after_complete` (a prerequisite item completed), `min_score` (best graded attempt of an
  assessment at least X percent) or `date`. The ONE verdict is `lms.unlock_blocked(...)`. It is enforced in `lms.learner_item_access` (the gate EVERY learner call on an
  item already goes through: progress, attempt start / save / submit, assignment upload and hand-in) and in the content reads (outline lock, item, file download,
  video playback), so a direct request for a locked item or a direct attempt start is refused exactly like a date-locked item (403 `not_visible` family), not just hidden in a list.
  Staff are never blocked. An **override** (`unlock_overrides`: per learner and target, reason mandatory, optional end, revoked never deleted) is audited with the reason; permission
  `unlock.override` (instructors and assistants of the class, institution admins); the learner sees that the item was opened for them, never the reason. It sets aside unlock RULES only,
  not an item's own opening date. A rule cannot point at
  an item of its own module/item, and a rule that would close a cycle is refused (an advisory lock per offering serialises the check).
  Consequence worth knowing: adding a rule while a learner has an attempt in progress blocks their further saves of THAT attempt; rules should be set before a batch starts.
- **Program completion** (`completion_rules` of the program: minimum learning completion percentage, mandatory assessments passed, minimum percentage per skill,
  practical (assignment) items submitted, final assessment passed, minimum final percentage). `lms.program_evaluate(tenant, program, membership, p_now)` is deterministic,
  decides every rule with exact comparisons (85 % exactly passes, one below fails), and writes an append-only snapshot with a reason for every rule; a re-run that changes nothing
  writes nothing.

### Certificates

- **Approval and issue**: `POST /training-programs/:id/learners/:membershipId/certificate` (`requestKey`) re-runs the evaluator, refuses an ineligible learner with the failing rules
  (409 `not_eligible`) and issues ONE certificate per person and program (partial unique index on the live one; a person advisory lock serialises two approvals; the same key returns
  the same row). A program may require a platform administrator's approval (`requirePlatformApproval`, the status `pending_platform`, `/platform/certificates/...`).
  The approval, its audit row and the PDF job are one transaction.
- **The record is immutable and signed**: a guard trigger refuses any change except revocation (status, reason, who, when, once); the signature is the key ring's `seal` over a payload
  of ids, level and instants WITHOUT the holder's name, so the public check re-derives it and a copied row or a re-dated row fails. The number is 17 characters of Crockford base 32
  with a Luhn mod 32 check character: a typo or a transposition is not a number, so the check can tell "mistyped" from "unknown" without a lookup.
- **Public verification** (`GET /api/certificates/verify/:code`, no session, strict rate limit, `Cache-Control: no-store`): a typo, an unknown number and a pending one answer the same;
  a valid or revoked certificate shows the holder, program, level, college and dates (the holder's name is what a verifier needs; the privacy notice must say so: `docs/legal-questions.md`), and the percentage only if `showScoresInVerification`.
- **Revocation** is a status with a private reason (audited without it); a new certificate can follow. **The PDF** is made by a worker job (`certificates.pdf`), hand-written
  and deterministic (same record, same bytes), with a QR code to the check; it is stored through `StorageProvider`. Fonts are not embedded (post-launch).
- **Erasure**: the certificate record keeps the academic fact (level, dates, number) and the PDF object is deleted by the erasure core, as the holder's name is in it
  (`docs/data-retention.md`; question 11 of `docs/legal-questions.md` asks counsel whether the record may stay).

### Monitoring a batch

- `lms.batch_monitor(tenant, batch, now)` is one inlinable SQL function (no CTE, no SET clause; the settings are read once behind `OFFSET 0`; learners are reached by unique-key
  laterals). "Behind" is the same rule as `lms.atrisk_flags`, and a parity test compares them. The monitor, the summary (counts only) and the trainer notes use it. A note
  (`learner_interventions`) is private to staff, the app role can only SELECT and INSERT it, the audit row carries no text, and the erasure core scrubs the text.
  There is no risk score and no ranking, as in step 12.

### Installing a program (`pnpm program:install`)

- Installing a program package through the product (an upload screen, validation of a third party's file, upgrades) was **deferred**: it has an isolation risk (a package is
  data that creates rows in a college) and an effort of about 5-8 days (`docs/post-launch.md`). The owner-side command exists instead: `src/program-package/`,
  `docs/irc-backend.md`. It works over the owner connection with the guard of `demo:seed` (never production unless `--allow-production` AND `--confirm-production <slug>`,
  hosts on the allowlist), in ONE transaction under an advisory lock per college and code, idempotent per code and version, with an audit row, and writes only structure
  (courses, offerings in draft, modules, items, skills, the program). A different version of an installed code is refused (an upgrade is not built).
- **Evaluator performance** (migration 0082, measured in `docs/benchmarks.md` "Step 15"): the learning-completion step reads progress by unique-key probes instead of scanning by
  item, and skill evidence is read once per evaluation. Both were found by the 5,000-learner benchmark in a college without statistics.


## Not decided here / out of scope of part A

See `docs/post-launch.md` "Programs, skills and certificates".

## Revocations survive a restore (Part E, migration 0097)

A restore of a backup older than a revocation would bring the certificate back as valid. Revocations therefore go into the same ledger outside
the database as erasures (`core/erasure-ledger.ts`, level `certificate`: certificate id, college id, instant). The `certificates.revocation_ledger`
job writes what is still owed, and `pnpm privacy:reapply-erasures` revokes again (idempotent, audited as `certificate.revoked_after_restore` with no
actor). The reason is free text and is not written outside the database: a re-applied revocation says so instead. Between a revocation and the next
run of the job (`PRIVACY_ERASURE_SCAN_SECONDS`) a restore can still lose it, as with an erasure.

## Deleting a program (added later, migration 0099)

- A **soft delete** (`training_programs.deleted_at`): certificates, evaluations and audit entries point at the row. Refused (409 `program_has_learners`) while any batch has an
  active learner. The batches are closed first, which takes their row locks, so an enrolment in flight is counted or finds the batch closed.
- A deleted program and its batches are 404 on the program, batch, report and trainer lists. Its code stays taken (also for `pnpm program:install`). There is no restore screen.
- A **stage** is still removed for good, and only while the program has no batch at all, so no learner's history can hang on it.
