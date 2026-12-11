# Blind key audit (11 Dec 2026)

Solvers were separate model agents given only the questions (stems and shuffled options, pairs and steps; no keys,
explanations or lesson text). A script compared their answers with the keys.

| Set                                                      | Questions | Solvers        | Agreed with the key | Disagreed | Flagged    |
| -------------------------------------------------------- | --------- | -------------- | ------------------- | --------- | ---------- |
| Advanced levels and cross-domain final                   | 434       | 2, independent | 434 and 434         | 0         | 6 distinct |
| LLM Foundation and Practitioner, GenAI Foundation        | 270       | 1              | 270                 | 0         | 1          |
| GenAI Practitioner, Power BI Foundation and Practitioner | 263       | 1              | 259                 | 4         | 3          |
| Security Foundation and Practitioner                     | 186       | 1              | 185                 | 1         | 0          |

## Disagreements

- `gen-p-q091`: the solver answered with the value (184) instead of the letter; the value is the keyed one. No change.
- `sec-p-q100`: solver error (777 with umask 022 is 755). No change.
- `gen-p-q012`, `gen-p-q075`, `pbi-f-q072`: ordering questions with more than one defensible order. Reworded.

## Flags that led to a change

`gen-f-q040`, `pbi-f-q055`, `sec-x-q015`, `pbi-a-q074`, `pbi-x-q015`, `sec-a-q011`, `sec-a-q014`: ambiguity in an order,
a numeric rounding or a rate limit reading. Each was reworded so that one answer is defensible.
`gen-a-q069` was flagged for synonyms; the blank already accepts verify, check and review.

## Shape of the bank

Correct single-choice positions: A 26%, B 25%, C 25%, D 24%. The correct option is strictly the longest in 30% of
single-choice questions (chance is about 25%). Near-duplicate stems: none (checked by `pnpm curriculum:check`).

## What this audit does not show

- The solvers are the same model family as the writers, so agreement does not rule out a shared mistake. Perfect
  agreement on the Advanced set says the keys are consistent and unambiguous to that model, not that the questions are
  hard enough or correct in every fact.
- No human subject-matter expert has reviewed the questions. That review is still needed before graded use.
- The questions reworded after the audit were not re-solved.
