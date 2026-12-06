# ADR 0028: training programs, skills, unlock rules and certificates

Status: part A in progress (backend and API contracts only; no new screens). Builds on ADR 0013 (courses), 0017 / 0018 (assessments, assignments),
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
  Staff are never blocked. An **override** (`unlock_overrides`: per learner and target, reason mandatory, revoked never deleted) is audited with the reason. A rule cannot point at
  an item of its own module/item, and a rule that would close a cycle is refused (an advisory lock per offering serialises the check).
  Consequence worth knowing: adding a rule while a learner has an attempt in progress blocks their further saves of THAT attempt; rules should be set before a batch starts.
- **Program completion** (`completion_rules` of the program: minimum learning completion percentage, mandatory assessments passed, minimum percentage per skill,
  practical (assignment) items submitted, final assessment passed, minimum final percentage). `lms.program_evaluate(tenant, program, membership, p_now)` is deterministic,
  decides every rule with exact comparisons (85 % exactly passes, one below fails), and writes an append-only snapshot with a reason for every rule; a re-run that changes nothing
  writes nothing.

### Certificates

(See the second half of this document, written with part A.4.)

## Not decided here / out of scope of part A

See `docs/post-launch.md` "Programs, skills and certificates".
