# ADR 0037: Loading a whole curriculum into a college

Status: accepted (step 17). Context: `docs/curriculum/` and `backend/program-packages/ai-industry-ready-pro/`.

## Problem

The program installer (ADR 0028) creates structure only: no lesson body, no question, no assignment. The Professional
Track is 110 lessons, 1,153 questions, 47 quizzes and exams, 17 assignments and 89 files, written as Markdown and JSON.

## Decision

1. **Content is files in the repository**, one Markdown file per lesson, one JSON file per question bank, checked by
   `pnpm curriculum:check` (structure, counts, answer shape, near-duplicates) and `pnpm curriculum:snippets` (runs the
   code marked runnable, never on the development database).
2. **Two stages**: `installProgram` makes the structure in one owner transaction; then everything else goes through the
   product's own services with a synthesized request context of a named administrator. Every rule the product enforces
   (rich text allow-list, upload checks, permissions, audit) applies to the content.
3. **Idempotent by stable keys.** `lms.curriculum_keys` maps a content key to the object it made and the hash of what was
   written; a second run writes only what changed. `lms.curriculum_installs` holds the outline the two screens read.
4. **Guarded like the demo**: production only with `--allow-production` and `--confirm-production <slug>`.
5. **Held-out exam questions**: questions marked for the exam pool carry their own tag, and no practice quiz draws it.
6. **Reading side**: one module `curriculum` (`GET /curriculum/path` for the learner, `GET /curriculum/manage` for staff),
   computed on read; the staff view hides a number built from fewer than 5 learners.

## Consequences

- The load is not one transaction. A run that fails part way is repeated; the keys make the repeat continue.
- Removing a lesson or a question from the files does not remove it from a college.
- A change to a module title of an installed program is not applied (the installer does not rename).
- The package format of ADR 0028 is unchanged; the starter program `AIIR` is untouched.

## Alternatives rejected

- SQL inserts: bypasses validation, audit and the immutable version rules.
- Extending the program package format to carry content: a 20-file definition of a few megabytes, and the same services
  would still be needed to write it.
