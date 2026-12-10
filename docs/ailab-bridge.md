# Design note: letting AI Skills Lab results count (skills, XP, completion, certificates)

Status: **design only, nothing is built.** Today a lab result affects only the lab's own progress page (ADR 0036). Background: ADR 0028 (programs, skills,
certificates), ADR 0030 (XP ledger).

## The smallest safe shape

Two separate bridges, shipped in this order:

1. **XP** for finishing a lab challenge. XP decides nothing, so mistakes are cheap.
2. **Skill evidence** from lab results, **off by default and switched on per program**. This one can change a certificate.

Completion needs no new rule: a program's existing skill minimums (`program_skills.min_percent`) read `lms.skill_evidence`, so lab evidence satisfies them as
soon as it is a source. The certificate needs no change either: its signed payload holds ids, level and instants, not how the level was reached.

## Which results qualify

| Lab result                       | Skill evidence         | Why                                                                                                    |
| -------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Data challenge attempt           | yes                    | data differs per learner, graded by code, attempts capped                                              |
| SOC log analysis, secure code    | yes                    | seeded per learner, graded by code, capped (code review draws 5 of 8 snippets, so answers can be told) |
| Offline CTF                      | yes, per puzzle solved | the flag differs per learner (the method can still be told)                                            |
| Prompt Arena run (not reference) | later, if at all       | the same prompt scores the same for everyone: copying is trivial                                       |
| RAG Lab, Sampling Lab            | no                     | settings can be searched exhaustively at no cost; sampling has no score                                |
| Project check                    | no                     | structure only, never validated against real Power BI files, and purged after 30 days                  |

The runs and attempts used are kept while the membership exists, so evidence can be **read live from them**, as quiz evidence is read from attempts. No new
store of results is needed.

## Migration sketch (the next free number is 0104)

```sql
-- the college opts a program in, challenge by challenge; a skill tag alone must not move any program
CREATE TABLE lms.program_lab_challenges (
  tenant_id uuid, program_id uuid, domain text CHECK (domain IN ('data', 'security')),
  challenge_id uuid, points numeric NOT NULL CHECK (points BETWEEN 1 AND 100),
  PRIMARY KEY (tenant_id, program_id, domain, challenge_id)
);  -- RLS enabled and forced, composite FKs ON DELETE RESTRICT

-- skill_tags.target_kind gains 'lab_challenge' (the college says which skill a challenge measures)
-- xp_events and xp_ledger: source_type gains 'lab'
-- lms.skill_evidence: one more branch, "lab_ev", in the UNION ALL (CREATE OR REPLACE the LATEST definition, keeping every SET clause)
-- triggers on ailab_data_attempts and ailab_security_attempts (and flag solves): skill mark + xp event
```

A challenge's id is one of two tables by `domain`, so a single foreign key cannot cover it; use two nullable typed columns with a check, as the leaderboard
tables do with generated columns.

**The evidence branch.** For each learner and opted-in challenge, the best attempt: `earned = points x passed / total`, `possible = points`, times the tag
weight. **Exact-fraction rule** (migration 0089): count `earned` in units of 1 / 232792560 (lcm 1..20) and divide once after the sum; every lab total is at
most 20 today, so each value is a whole number of units. Assert that in the grading code, so a future 24-part challenge cannot silently round. Use the pass
fraction, never the lab's displayed 0-100 score, which is already rounded (and, for prompts, mixes in length).

**XP.** `source_type = 'lab'`, `source_id` = the challenge (CTF: one per puzzle), awarded when the best result first reaches 60 % (the lab's "Practitioner"
line). The ledger's unique key then gives **one award per challenge, ever**: repeating it pays nothing. Count lab XP inside the existing daily cap. The trigger
writes the event in the attempt's transaction; the `rewards.award` job does the rest. Leave `program_id` empty, and check the board rebuild before deciding
whether lab XP shows on program boards.

**The BigInt reference** in `training.skills.rollup.test.ts` gets the same branch; that parity test is the proof.

## Lock order

- The attempt statement keeps its lock order (counter, then attempt). Its triggers then touch only `xp_events` (insert, `ON CONFLICT DO NOTHING`) and
  `skill_dirty` (upsert), and take **no advisory lock**.
- XP: unchanged, `rewards:<tenant><membership>` -> `xp_events` -> `learner_rewards`.
- Skills: the rollup claims marks `FOR UPDATE SKIP LOCKED`. An attempt for a learner whose mark is claimed waits for that batch to commit; measure it, and
  test with a held lock that no cycle forms with the erasure core, which locks the membership first.
- Changing a program's lab list marks every active batch learner (as a tag change does today).

## Privacy

- Nothing new about a person is stored: evidence is computed from rows that are already exported and erased (`privacy_erase_core` steps 13-15), and XP rows are
  already covered by the rewards export and erasure. `learner_skill_scores` and evaluations are derived and already handled.
- Lab results become part of an academic judgement. Say so to learners **before** they practise (today the lab says a level is practice progress, not a
  certificate; that wording must change for an opted-in program), and ask counsel with `docs/legal-questions.md`.
- A certificate already issued keeps its level even if the attempts behind it are later erased. That is the same position as with quizzes.
- Teaching staff would see lab-derived skill scores per learner. The lab's staff summary deliberately shows no names, so this is a new disclosure.

## Abuse risks

| Risk                               | What limits it                                | What does not                                                                       |
| ---------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| Farming XP by repetition           | one award per challenge, daily cap            | -                                                                                   |
| Retrying until right               | attempt caps (default 5), flag lockout        | results say which question was wrong, so five tries help a lot                      |
| Sharing answers                    | per-learner data and flags                    | the method, a DAX formula or a script can be shared; code review snippets repeat    |
| Someone else does the work         | nothing                                       | the lab is unproctored: keep its share of any skill small                           |
| A staff member raises a cap late   | audit row                                     | earlier learners had fewer tries                                                    |
| A challenge changes under learners | definition and seed versions on every attempt | decide: count the best attempt of any version (proposed) or of the current one only |
| Rotating `AILAB_SEED_SECRET`       | old attempts stay scored                      | key lookups for old attempts no longer match                                        |

Keep the lab's share small by construction: a program should require at least one proctored or human-marked piece of evidence (its final assessment already
does), and `points` should keep lab evidence below roughly a third of a skill's total. The note does not propose enforcing that share in SQL.

## Effort

| Step                                                                                     | Days     |
| ---------------------------------------------------------------------------------------- | -------- |
| XP: migration, triggers, settings (points, switch), rebuild, export labels, tests        | 2        |
| Skill evidence: tables, tag kind, function branch, marks, reference test, erasure checks | 3 to 4   |
| API and screens: opt-in per program, tagging a challenge, wording for learners and staff | 2 to 3   |
| Benchmark at 5,000 learners without statistics, isolation and fuzz coverage, docs, ADR   | 1 to 2   |
| **Total**                                                                                | **8-11** |

Questions to settle first: may a lab result change a certificate level at all (it enters the overall score, not only the skill minimums)? Does switching the lab
off for a college keep earlier evidence (proposed: yes)? Do placement tests and recommendations see lab evidence (proposed: recommendations yes, placement no)?

## What I would build first

XP only, for the data and security challenges: about two days, no change to any score or certificate, reversible by switching the rule's points to zero (awards
already made stay in the ledger), and it shows whether students use the lab more when it pays. Then, after a term of real attempt data and a decision from the
college that unproctored practice may count, add skill evidence for the seeded data and security challenges only, per program, off by default. I would not let
Prompt Arena or RAG Lab results into a certificate in their present form.
