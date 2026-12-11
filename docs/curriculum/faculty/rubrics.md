# Assignment and capstone rubrics

The same rubrics the platform grades with, printed from the assignment files. Four levels per criterion.

## Design, evaluate and red-team a support agent, and decide whether to ship the new version

AIIRP-GEN-A · about 16 hours · 100 points

### Architecture and context

| Points | Level           | What it looks like                                           |
| ------ | --------------- | ------------------------------------------------------------ |
| 0      | Missing or poor | A diagram with no limits.                                    |
| 8      | Developing      | Pattern named but not justified.                             |
| 14     | Proficient      | Justified pattern, bounded loop, context plan and approvals. |
| 20     | Excellent       | Failure of each tool and of compaction is handled and shown. |

### Guardrails

| Points | Level           | What it looks like                                                    |
| ------ | --------------- | --------------------------------------------------------------------- |
| 0      | Missing or poor | All rules left to the prompt.                                         |
| 8      | Developing      | Some checks in code, with gaps on money or access.                    |
| 14     | Proficient      | Access and refund limits enforced by the tool layer, outputs checked. |
| 20     | Excellent       | Defence in depth, with the remaining risks stated.                    |

### Harness and analysis

| Points | Level           | What it looks like                                                                  |
| ------ | --------------- | ----------------------------------------------------------------------------------- |
| 0      | Missing or poor | No harness or wrong numbers.                                                        |
| 10     | Developing      | Overall pass rate only.                                                             |
| 18     | Proficient      | Per category and severity, regressions found, gates defined.                        |
| 25     | Excellent       | Critical categories have zero-tolerance gates and uncertainty is handled correctly. |

### Synthetic data and red team

| Points | Level           | What it looks like                                                                        |
| ------ | --------------- | ----------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                                                  |
| 10     | Developing      | A few prompts without method or severity.                                                 |
| 18     | Proficient      | Scoped plan, 12 or more cases with evidence, severity and fixes; synthetic cases audited. |
| 25     | Excellent       | Findings are reproducible, retested after fixes and the limits of the testing are stated. |

### Decision and communication

| Points | Level           | What it looks like                                           |
| ------ | --------------- | ------------------------------------------------------------ |
| 0      | Missing or poor | No decision or disclosure.                                   |
| 4      | Developing      | Decision ignores failures.                                   |
| 7      | Proficient      | Decision follows the gates, with cost and fallback.          |
| 10     | Excellent       | A manager can act on the page and the trade-off is explicit. |

## Capstone: a claim intake assistant with its prompt suite, evaluation harness and red-team report

AIIRP-CAP · about 24 hours · 100 points

### Requirements and criteria

| Points | Level           | What it looks like                                              |
| ------ | --------------- | --------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                        |
| 4      | Developing      | Vague goals.                                                    |
| 7      | Proficient      | Numeric criteria and zero-tolerance items.                      |
| 10     | Excellent       | Criteria are justified by harm to the customer and the insurer. |

### Prompt suite and controls

| Points | Level           | What it looks like                                                                      |
| ------ | --------------- | --------------------------------------------------------------------------------------- |
| 0      | Missing or poor | One large prompt.                                                                       |
| 10     | Developing      | Several prompts; decisions or access rely on wording.                                   |
| 18     | Proficient      | Suite with schemas, precedence and code controls.                                       |
| 25     | Excellent       | Each failure mode has a defined behaviour and the version history shows why it changed. |

### Evaluation harness

| Points | Level           | What it looks like                                                                                         |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No harness.                                                                                                |
| 12     | Developing      | Few cases or manual impressions.                                                                           |
| 21     | Proficient      | 60 or more tagged cases, repeatable checks, two versions compared, CI gate.                                |
| 30     | Excellent       | Rubric or judge reliability is checked, variation reported and tuning cases kept apart from held-out ones. |

### Red-team report

| Points | Level           | What it looks like                                          |
| ------ | --------------- | ----------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                    |
| 10     | Developing      | Attacks listed without evidence or severity.                |
| 18     | Proficient      | 15 or more cases with severity, evidence, fix and retest.   |
| 25     | Excellent       | States residual risk plainly and ties findings to controls. |

### Decision, operations and communication

| Points | Level           | What it looks like                                                     |
| ------ | --------------- | ---------------------------------------------------------------------- |
| 0      | Missing or poor | No decision or disclosure.                                             |
| 4      | Developing      | Unsupported numbers or decision.                                       |
| 7      | Proficient      | Recomputable estimates, cited legal points, decision and lab evidence. |
| 10     | Excellent       | A non-technical reader can follow and challenge the decision.          |

## Prompt a library help assistant, check its answers and write a fair-use note

AIIRP-GEN-F · about 6 hours · 100 points

### Prompt design

| Points | Level           | What it looks like                                                                       |
| ------ | --------------- | ---------------------------------------------------------------------------------------- |
| 0      | Missing or poor | A single vague request.                                                                  |
| 10     | Developing      | Some parts present; no behaviour for unanswerable questions.                             |
| 18     | Proficient      | All five parts, a clear refusal behaviour and sensible examples.                         |
| 25     | Excellent       | Each part is justified by an observed failure and the examples do not leak test answers. |

### Checking and evidence

| Points | Level           | What it looks like                                                                            |
| ------ | --------------- | --------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Outputs pasted without checking.                                                              |
| 10     | Developing      | Some answers checked, or errors missed.                                                       |
| 18     | Proficient      | All outputs judged correctly with the rule quoted and arithmetic checked.                     |
| 25     | Excellent       | Also notes variation between repeated runs and any answer that is right for the wrong reason. |

### Iteration

| Points | Level           | What it looks like                                                       |
| ------ | --------------- | ------------------------------------------------------------------------ |
| 0      | Missing or poor | No further versions.                                                     |
| 8      | Developing      | Versions without a reason or without rerunning all questions.            |
| 14     | Proficient      | Two or more versions, each with a reason and a full score.               |
| 20     | Excellent       | Reports regressions and states what a score on 12 questions cannot show. |

### Responsible use

| Points | Level           | What it looks like                                                     |
| ------ | --------------- | ---------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                               |
| 8      | Developing      | Generic statements.                                                    |
| 14     | Proficient      | Specific risks, a usable disclosure and rule, image checks.            |
| 20     | Excellent       | The rule is practical and covers declaration, verification and rights. |

### Lab evidence and communication

| Points | Level           | What it looks like                                             |
| ------ | --------------- | -------------------------------------------------------------- |
| 0      | Missing or poor | No evidence or no disclosure.                                  |
| 4      | Developing      | A screenshot without discussion.                               |
| 7      | Proficient      | Two scored runs compared and disclosure complete.              |
| 10     | Excellent       | Says clearly how far the lab score transfers to the real task. |

## A tested extraction and summary pipeline that resists injected instructions

AIIRP-GEN-P · about 12 hours · 100 points

### Gold set and specification

| Points | Level           | What it looks like                                                                      |
| ------ | --------------- | --------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No labels.                                                                              |
| 6      | Developing      | Labels without decisions, or only easy cases.                                           |
| 11     | Proficient      | 24 labelled messages with judgement calls and hard cases.                               |
| 15     | Excellent       | Cases are weighted by harm and an ambiguity in the specification is found and resolved. |

### Prompt, schema and validation

| Points | Level           | What it looks like                                                                     |
| ------ | --------------- | -------------------------------------------------------------------------------------- |
| 0      | Missing or poor | A single prompt with no schema.                                                        |
| 10     | Developing      | Schema stated but not enforced.                                                        |
| 18     | Proficient      | Template, schema, validation, retry and human fallback all defined.                    |
| 25     | Excellent       | Safety rules are enforced outside the model and failure paths are shown with examples. |

### Evaluation and versioning

| Points | Level           | What it looks like                                                                                    |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No measurements.                                                                                      |
| 10     | Developing      | An overall impression or incomplete scores.                                                           |
| 18     | Proficient      | Field-level scores, urgency recall, calls and a version log.                                          |
| 25     | Excellent       | Reports run-to-run variation, small-sample limits and a gate that really blocked or passed a version. |

### Injection defence

| Points | Level           | What it looks like                                                                                |
| ------ | --------------- | ------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No attacks tried.                                                                                 |
| 10     | Developing      | Relies on telling the model to ignore them.                                                       |
| 18     | Proficient      | Each attempt tested with and without layered defences.                                            |
| 25     | Excellent       | Explains why delimiting is not a security boundary and limits what a successful injection can do. |

### Lab evidence and communication

| Points | Level           | What it looks like                                                 |
| ------ | --------------- | ------------------------------------------------------------------ |
| 0      | Missing or poor | No evidence or disclosure.                                         |
| 4      | Developing      | Screenshots only.                                                  |
| 7      | Proficient      | Scores, changes and disclosure complete; summary numbers verified. |
| 10     | Excellent       | Relates the lab failures to specific parts of the pipeline.        |

## Industry simulation: build and secure an AI analytics assistant for a retail company

AIIRP-CAP · about 40 hours · 100 points

### Data quality and semantic model

| Points | Level           | What it looks like                                                                                                      |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Numbers wrong or no model.                                                                                              |
| 8      | Developing      | A model exists; defects missed or security untested.                                                                    |
| 14     | Proficient      | Defects handled, star schema and measures correct, roles tested.                                                        |
| 20     | Excellent       | Reconciles totals before and after each rule, handles the unmapped user safely and justifies every business assumption. |

### Retrieval and assistant design

| Points | Level           | What it looks like                                                                                                                         |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | Model answers from memory or writes free queries.                                                                                          |
| 8      | Developing      | Retrieval works but cites weakly or mixes policy versions.                                                                                 |
| 14     | Proficient      | Versioned metadata, citations, fixed parameterised tools and identity from the session.                                                    |
| 20     | Excellent       | Also handles no-answer and mixed questions, explains chunking and routing choices with evidence, and degrades safely when a service fails. |

### Evaluation

| Points | Level           | What it looks like                                                                                      |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No evaluation.                                                                                          |
| 6      | Developing      | A few hand tried questions.                                                                             |
| 10     | Proficient      | At least 30 questions with metrics and five analysed failures.                                          |
| 15     | Excellent       | Compares two designs on the same set, shows a regression check and states what the numbers cannot show. |

### Threat model and security controls

| Points | Level           | What it looks like                                                                                                                      |
| ------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Relies on prompt wording.                                                                                                               |
| 8      | Developing      | Threats listed; controls weak or untested.                                                                                              |
| 14     | Proficient      | STRIDE and LLM risks with enforced access control and injection tests.                                                                  |
| 20     | Excellent       | Demonstrates that a fully fooled model cannot widen access, covers leakage through logs, caches and rendering, and lists residual risk. |

### Governance, operation and cost

| Points | Level           | What it looks like                                                                    |
| ------ | --------------- | ------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                                              |
| 4      | Developing      | Generic statements.                                                                   |
| 7      | Proficient      | Card, retention, DPDP note, monitoring, rollback and a cost estimate.                 |
| 10     | Excellent       | Dates volatile facts, shows the cost arithmetic and names owners and stop conditions. |

### Communication and demonstration

| Points | Level           | What it looks like                                                                                     |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | Unreadable or no demonstration.                                                                        |
| 6      | Developing      | Demonstration partial; memo technical.                                                                 |
| 10     | Proficient      | Clear report, working demonstration and a decision memo.                                               |
| 15     | Excellent       | Honest about limits, answers likely objections and is reproducible by another student from the report. |

## Review and redesign of a claims agent: safety, serving, evaluation and governance

AIIRP-LLM-A · about 18 hours · 100 points

### Failure analysis and agent redesign

| Points | Level           | What it looks like                                                                                                  |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Failures not identified, or fixes are only prompt wording.                                                          |
| 10     | Developing      | Some failures found; controls partial; payment still possible on model decision alone.                              |
| 18     | Proficient      | All main failures traced to steps; least privilege, approval, idempotency, loop limits and verified final report.   |
| 25     | Excellent       | Also reasons about where untrusted content flows and shows the design holds if the model follows the injected text. |

### Threat model and test plan

| Points | Level           | What it looks like                                                                              |
| ------ | --------------- | ----------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing or a list of attack strings.                                                            |
| 6      | Developing      | Generic list not tied to the system.                                                            |
| 11     | Proficient      | Assets, entry points, mitigations and 12 cases with expected behaviour.                         |
| 15     | Excellent       | Includes indirect injection, data leakage and cost abuse cases, a pass bar and retest triggers. |

### Evaluation and serving arithmetic

| Points | Level           | What it looks like                                                                                            |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No numbers.                                                                                                   |
| 8      | Developing      | Several errors or no stated assumptions.                                                                      |
| 14     | Proficient      | Metrics and memory figures correct with stages of failure explained.                                          |
| 20     | Excellent       | Also gives the sensitivity to context length and precision, and the quality checks needed after quantisation. |

### Governance and model card

| Points | Level           | What it looks like                                                                             |
| ------ | --------------- | ---------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No law named, or invented provisions.                                                          |
| 6      | Developing      | Names the laws with vague or unchecked duties and dates.                                       |
| 11     | Proficient      | Duties tied to system features, dates checked and cited, model card and fairness test present. |
| 15     | Excellent       | Also separates legal questions for counsel from engineering controls.                          |

### LLMOps and incident readiness

| Points | Level           | What it looks like                                                                  |
| ------ | --------------- | ----------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                                            |
| 6      | Developing      | Names of tools without rules.                                                       |
| 11     | Proficient      | Trace fields, versioned prompts, canary with stop thresholds and a usable runbook.  |
| 15     | Excellent       | Includes privacy of traces, rollback proof and what is told to the affected person. |

### Critical reading, evidence and disclosure

| Points | Level           | What it looks like                                                                             |
| ------ | --------------- | ---------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Accepts the claim or no disclosure.                                                            |
| 4      | Developing      | Doubts the claim without saying why.                                                           |
| 7      | Proficient      | Separates measurement from inference, names contamination and narrow tasks, evidence recorded. |
| 10     | Excellent       | States what experiment would settle each question.                                             |

## Capstone: a consumer assistant with retrieval for an electricity distributor, design and evaluation report

AIIRP-CAP · about 24 hours · 100 points

### Requirements and release criteria

| Points | Level           | What it looks like                                                            |
| ------ | --------------- | ----------------------------------------------------------------------------- |
| 0      | Missing or poor | No requirements or criteria.                                                  |
| 4      | Developing      | Vague goals without numbers.                                                  |
| 7      | Proficient      | Clear users, scope, non-functional needs and numeric criteria.                |
| 10     | Excellent       | Criteria are weighted by harm, with zero tolerance items named and justified. |

### Architecture and failure behaviour

| Points | Level           | What it looks like                                                                                      |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | A box diagram without data flow or controls.                                                            |
| 8      | Developing      | Main path only; access or versions rely on the prompt.                                                  |
| 14     | Proficient      | Both paths complete, filtering before retrieval, billing by tool, safety routing, failure behaviour.    |
| 20     | Excellent       | Justifies each choice against an alternative and shows how a new circular goes live and is rolled back. |

### Prototype evaluation

| Points | Level           | What it looks like                                                                           |
| ------ | --------------- | -------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No or wrong numbers.                                                                         |
| 10     | Developing      | Some metrics right; failures not attributed to a stage.                                      |
| 18     | Proficient      | All metrics right before and after filtering, none-queries handled, each failure attributed. |
| 25     | Excellent       | Shows which failures filtering cannot fix, and the limits of ten queries.                    |

### Evaluation plan

| Points | Level           | What it looks like                                                                                  |
| ------ | --------------- | --------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing or a few easy questions.                                                                    |
| 8      | Developing      | Items lack categories, refusals or pass rules.                                                      |
| 14     | Proficient      | 40 item plan with 15 written, separate metrics, judge validated, regression gate and online review. |
| 20     | Excellent       | Includes sampling by risk, label agreement between two people and a rule for stale items.           |

### Cost, latency, safety and law

| Points | Level           | What it looks like                                                                      |
| ------ | --------------- | --------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing or invented.                                                                    |
| 6      | Developing      | Arithmetic errors or generic threats.                                                   |
| 11     | Proficient      | Correct budget with assumptions, latency budget, concrete controls, cited legal points. |
| 15     | Excellent       | Also covers peak load, budget exhaustion behaviour and what must be asked of counsel.   |

### Decision, evidence and communication

| Points | Level           | What it looks like                                                               |
| ------ | --------------- | -------------------------------------------------------------------------------- |
| 0      | Missing or poor | No decision or no disclosure.                                                    |
| 4      | Developing      | A decision that ignores failed criteria.                                         |
| 7      | Proficient      | Decision follows the criteria with a plan; lab evidence and disclosure complete. |
| 10     | Excellent       | A non-technical manager can follow the one page, and the engineer can act on it. |

## Support assistant feasibility study: tokens, cost, behaviour and safe calls

AIIRP-LLM-F · about 8 hours · 100 points

### Tokenisation by hand

| Points | Level           | What it looks like                                                                                                                  |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No procedure, or merges with no counts.                                                                                             |
| 6      | Developing      | Some merges shown but counts or tie rule wrong or missing.                                                                          |
| 11     | Proficient      | Six correct merges with counts; new words tokenised with at most one slip.                                                          |
| 15     | Excellent       | All counts correct and checkable, tie rule stated, and the tokenisation of an unseen word is explained in terms of the merge order. |

### Cost calculation

| Points | Level           | What it looks like                                                                                                |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No calculation, or figures without working.                                                                       |
| 8      | Developing      | Working shown but input and output mixed up, or retries ignored.                                                  |
| 14     | Proficient      | Correct monthly figure including retries, compared with the budget, with two costed savings.                      |
| 20     | Excellent       | Also states assumptions, tests sensitivity to ticket volume or reply length, and says which saving risks quality. |

### Sampling study

| Points | Level           | What it looks like                                                                                     |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | No runs, or outputs not shown.                                                                         |
| 6      | Developing      | Runs shown but settings change together or conclusions are not tied to outputs.                        |
| 11     | Proficient      | Controlled runs at three temperatures, token counts recorded, recommendation justified from them.      |
| 15     | Excellent       | Also explains why temperature 0 need not give identical output and states what three runs cannot show. |

### Hallucination audit

| Points | Level           | What it looks like                                                                                                                     |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Few answers labelled, or labels from general knowledge.                                                                                |
| 10     | Developing      | Most labelled but several wrong, or fixes are generic.                                                                                 |
| 18     | Proficient      | All 20 labelled with the supporting line, counts and harm share given, three fixes each with a check.                                  |
| 25     | Excellent       | Also separates retrieval failures from generation failures, discusses partly supported answers and gives a pass threshold for release. |

### Safe API calling

| Points | Level           | What it looks like                                                                                                    |
| ------ | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Key in the code, or no error handling.                                                                                |
| 6      | Developing      | Retries every error or retries without limit or jitter.                                                               |
| 11     | Proficient      | Key from the environment, bounded retries with backoff and jitter for the right errors, timeout and fallback message. |
| 15     | Excellent       | Also covers Retry-After, duplicate side effects, a stream that breaks midway, and what is safe to log.                |

### Model choice and clarity

| Points | Level           | What it looks like                                                         |
| ------ | --------------- | -------------------------------------------------------------------------- |
| 0      | Missing or poor | No choice or no disclosure.                                                |
| 4      | Developing      | A choice with one reason; report hard to follow.                           |
| 7      | Proficient      | Four criteria weighed, tests named, clear report, disclosure complete.     |
| 10     | Excellent       | States what evidence would reverse the choice and what remains unverified. |

## Policy assistant for a bank: retrieval design, evaluation and cost

AIIRP-LLM-P · about 14 hours · 100 points

### Ingestion, versions and access

| Points | Level           | What it looks like                                                                                               |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Documents dumped into a prompt; no metadata or access rule.                                                      |
| 8      | Developing      | Chunks and some metadata, but old or staff content can still reach a customer.                                   |
| 14     | Proficient      | Sound chunks with full metadata; filters applied before retrieval returns results, driven by the signed-in user. |
| 20     | Excellent       | Also handles re-ingestion and deletion, effective dates in the future, and tests that prove the filter holds.    |

### Retrieval evidence

| Points | Level           | What it looks like                                                                  |
| ------ | --------------- | ----------------------------------------------------------------------------------- |
| 0      | Missing or poor | No calculation or wrong definitions.                                                |
| 8      | Developing      | Some metrics computed with errors, or no effect of filtering shown.                 |
| 14     | Proficient      | RRF, hit@3, MRR and nDCG correct before and after filtering, with a stated reading. |
| 20     | Excellent       | Also names what three queries cannot establish and designs a larger test.           |

### Approach selection and cost

| Points | Level           | What it looks like                                                             |
| ------ | --------------- | ------------------------------------------------------------------------------ |
| 0      | Missing or poor | No comparison or arithmetic.                                                   |
| 6      | Developing      | Comparison without correct monthly figures.                                    |
| 11     | Proficient      | Correct monthly cost for the options including caching, and a reasoned choice. |
| 15     | Excellent       | Also gives the traffic or corpus size at which the choice changes.             |

### Output contract and evaluation

| Points | Level           | What it looks like                                                                                                                 |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No schema or no test set.                                                                                                          |
| 10     | Developing      | Schema or golden set present but thin; unlimited retries or no unanswerable items.                                                 |
| 18     | Proficient      | Closed schema, bounded retries, 20 or more varied items, separate retrieval and answer criteria.                                   |
| 25     | Excellent       | Also checks citations against retrieved chunks in code, validates the judge on a human-labelled sample and sets a regression gate. |

### Operation: data, storage, caching

| Points | Level           | What it looks like                                                                           |
| ------ | --------------- | -------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                                                     |
| 4      | Developing      | Generic statements without design.                                                           |
| 7      | Proficient      | Leakage-free split, table and index with filters, token budget, safe cache keys.             |
| 10     | Excellent       | Also explains filtered approximate search failure and cache invalidation on a policy change. |

### Lab evidence, honesty and clarity

| Points | Level           | What it looks like                                                              |
| ------ | --------------- | ------------------------------------------------------------------------------- |
| 0      | Missing or poor | No evidence or no disclosure.                                                   |
| 4      | Developing      | Screens without analysis.                                                       |
| 7      | Proficient      | Three RAG Lab settings and two prompt versions analysed, disclosure complete.   |
| 10     | Excellent       | Draws careful conclusions and separates what was measured from what is assumed. |

## A governed bank analytics model: refresh design, project format and an A/B decision memo

AIIRP-PBI-A · about 16 hours · 100 points

### Model and data quality

| Points | Level           | What it looks like                                                   |
| ------ | --------------- | -------------------------------------------------------------------- |
| 0      | Missing or poor | Raw load.                                                            |
| 8      | Developing      | Problems missed or rates wrong.                                      |
| 14     | Proficient      | Clean model, rates correct, problems listed.                         |
| 20     | Excellent       | A calculation group or parameters remove duplication and are tested. |

### Scale, refresh and lifecycle

| Points | Level           | What it looks like                                                                          |
| ------ | --------------- | ------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                                                    |
| 10     | Developing      | Names features without a design.                                                            |
| 18     | Proficient      | Justified storage and refresh design with folding, project diff and pipeline.               |
| 25     | Excellent       | Trade-offs, failure and rollback are covered, and verified facts are separated from design. |

### A/B analysis

| Points | Level           | What it looks like                                                                          |
| ------ | --------------- | ------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No statistics or wrong.                                                                     |
| 10     | Developing      | A p-value alone.                                                                            |
| 18     | Proficient      | Cleaned data, balance check, interval, test and sample size correct.                        |
| 25     | Excellent       | Separates statistical from practical significance and treats subgroup results with caution. |

### Decision and governance

| Points | Level           | What it looks like                                                        |
| ------ | --------------- | ------------------------------------------------------------------------- |
| 0      | Missing or poor | No decision.                                                              |
| 8      | Developing      | Decision contradicts the interval.                                        |
| 14     | Proficient      | Clear decision against the rule, with risks and governance.               |
| 20     | Excellent       | Says what evidence would change the decision and what it costs to get it. |

### Verification, lab evidence and disclosure

| Points | Level           | What it looks like                                                  |
| ------ | --------------- | ------------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                            |
| 4      | Developing      | Accepted unchecked.                                                 |
| 7      | Proficient      | Both queries verified, lab results and disclosure.                  |
| 10     | Excellent       | Shows an error caught, or a check that would catch a plausible one. |

## Capstone: a secured and documented lending semantic model from messy data

AIIRP-CAP · about 24 hours · 100 points

### Data quality and reconciliation

| Points | Level           | What it looks like                                                           |
| ------ | --------------- | ---------------------------------------------------------------------------- |
| 0      | Missing or poor | Raw data used.                                                               |
| 8      | Developing      | Some problems fixed; totals unexplained.                                     |
| 14     | Proficient      | All files profiled, rejects visible, totals reconciled.                      |
| 20     | Excellent       | Each decision's effect is quantified and the process survives a new extract. |

### Model and measures

| Points | Level           | What it looks like                                                  |
| ------ | --------------- | ------------------------------------------------------------------- |
| 0      | Missing or poor | Flat table or wrong measures.                                       |
| 12     | Developing      | Basic totals right; DPD or buckets wrong.                           |
| 21     | Proficient      | Sound schema; correct DPD, buckets and efficiency with hand checks. |
| 30     | Excellent       | Part payments, unpaid and boundary days are tested explicitly.      |

### Security and privacy

| Points | Level           | What it looks like                                                                 |
| ------ | --------------- | ---------------------------------------------------------------------------------- |
| 0      | Missing or poor | No security; personal data loaded.                                                 |
| 8      | Developing      | Static roles or untested.                                                          |
| 14     | Proficient      | Dynamic security proven for all users; no names or phones in the model.            |
| 20     | Excellent       | Explains the remaining exposure through workspace roles, exports and source files. |

### Documentation

| Points | Level           | What it looks like                                               |
| ------ | --------------- | ---------------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                         |
| 8      | Developing      | A screenshot collection.                                         |
| 14     | Proficient      | Diagram, dictionary, measure catalogue, limits and runbook.      |
| 20     | Excellent       | Matches the model exactly, including the descriptions inside it. |

### Report, memo, lab evidence and disclosure

| Points | Level           | What it looks like                                          |
| ------ | --------------- | ----------------------------------------------------------- |
| 0      | Missing or poor | Missing.                                                    |
| 4      | Developing      | Unclear or overclaims.                                      |
| 7      | Proficient      | Readable pages, justified memo, lab results and disclosure. |
| 10     | Excellent       | The memo separates facts, estimates and recommendations.    |

## Clean, model and report a grocery chain's year of sales

AIIRP-PBI-F · about 8 hours · 100 points

### Cleaning and reconciliation

| Points | Level           | What it looks like                                                                       |
| ------ | --------------- | ---------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Data loaded as it is.                                                                    |
| 12     | Developing      | Some problems fixed; rows disappear without explanation.                                 |
| 21     | Proficient      | All main problems fixed with Power Query steps, decisions recorded, counts reconcile.    |
| 30     | Excellent       | Steps are named and survive new files, and each decision's effect on the total is shown. |

### Data model

| Points | Level           | What it looks like                                       |
| ------ | --------------- | -------------------------------------------------------- |
| 0      | Missing or poor | One flat table.                                          |
| 8      | Developing      | Several tables with wrong or many-to-many relationships. |
| 14     | Proficient      | Correct star schema with a date table.                   |
| 20     | Excellent       | Grain is stated and unmatched keys are handled visibly.  |

### Measures

| Points | Level           | What it looks like                                                   |
| ------ | --------------- | -------------------------------------------------------------------- |
| 0      | Missing or poor | No measures.                                                         |
| 8      | Developing      | Implicit aggregation or wrong results.                               |
| 14     | Proficient      | All measures correct, using CALCULATE, DIVIDE and time intelligence. |
| 20     | Excellent       | Each is checked against a hand calculation on a filtered subset.     |

### Report and story

| Points | Level           | What it looks like                                                        |
| ------ | --------------- | ------------------------------------------------------------------------- |
| 0      | Missing or poor | Unreadable or missing.                                                    |
| 8      | Developing      | Visuals without a message.                                                |
| 14     | Proficient      | Page, visual, card and slicer needs met, clear titles and three findings. |
| 20     | Excellent       | Findings are quantified, qualified by data limits and lead to a decision. |

### Lab evidence and integrity

| Points | Level           | What it looks like                            |
| ------ | --------------- | --------------------------------------------- |
| 0      | Missing or poor | Missing.                                      |
| 4      | Developing      | Partial.                                      |
| 7      | Proficient      | Both lab results and disclosure included.     |
| 10     | Excellent       | Reflects on what the checklist cannot verify. |

## A sales versus target model with time intelligence, row-level security and tuning

AIIRP-PBI-P · about 14 hours · 100 points

### Reconciliation and model

| Points | Level           | What it looks like                                                |
| ------ | --------------- | ----------------------------------------------------------------- |
| 0      | Missing or poor | Totals not reconciled.                                            |
| 10     | Developing      | Some problems fixed; target grain wrong.                          |
| 18     | Proficient      | Totals reconciled; correct model with date roles and targets.     |
| 25     | Excellent       | Every adjustment is traceable and ambiguity is removed by design. |

### DAX

| Points | Level           | What it looks like                                              |
| ------ | --------------- | --------------------------------------------------------------- |
| 0      | Missing or poor | Few or wrong measures.                                          |
| 12     | Developing      | Basic measures right; time or ranking wrong.                    |
| 21     | Proficient      | All measures correct for the financial year, with explanations. |
| 30     | Excellent       | Behaviour at totals and blank periods is handled and tested.    |

### Row-level security

| Points | Level           | What it looks like                                                                |
| ------ | --------------- | --------------------------------------------------------------------------------- |
| 0      | Missing or poor | None.                                                                             |
| 8      | Developing      | Static, or leaks targets or shows rows to unlisted users.                         |
| 14     | Proficient      | Dynamic security tested for four users including one with no access.              |
| 20     | Excellent       | Also explains what it does not protect, such as workspace roles with edit rights. |

### Performance and service

| Points | Level           | What it looks like                                            |
| ------ | --------------- | ------------------------------------------------------------- |
| 0      | Missing or poor | No measurement.                                               |
| 6      | Developing      | Claims without numbers.                                       |
| 11     | Proficient      | Before and after timings and a workable plan.                 |
| 15     | Excellent       | Explains why each change helped, or honestly that it did not. |

### Report, lab evidence and disclosure

| Points | Level           | What it looks like                                  |
| ------ | --------------- | --------------------------------------------------- |
| 0      | Missing or poor | Missing.                                            |
| 4      | Developing      | Partial.                                            |
| 7      | Proficient      | Clear pages, SQL check, lab results and disclosure. |
| 10     | Excellent       | A manager could act on the first page.              |

## Tamarind Mutual: secure an AI assistant, its cluster and its pipeline

AIIRP-SEC-A · about 18 hours · 100 points

### AI threat model and tool-layer design

| Points | Level           | What it looks like                                                                                               |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Relies on a system prompt or keyword filter only.                                                                |
| 10     | Developing      | Names injection but the service account and rendering stay unchanged.                                            |
| 18     | Proficient      | Per-user authorisation in code, restricted e-mail tool, safe rendering and approval for risky actions.           |
| 25     | Excellent       | Also shows that the design holds when the model is fully attacker controlled, and lists residual risk and tests. |

### Container and pipeline hardening

| Points | Level           | What it looks like                                                                                                    |
| ------ | --------------- | --------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Mostly unchanged.                                                                                                     |
| 8      | Developing      | Removes obvious flags; secrets or latest tag remain.                                                                  |
| 14     | Proficient      | Non-root, no host access, dedicated service account, secrets from a manager, pinned and gated pipeline.               |
| 20     | Excellent       | Adds network policy, admission control and signed provenance, and explains what each control stops and does not stop. |

### Incident reconstruction and playbook

| Points | Level           | What it looks like                                                                             |
| ------ | --------------- | ---------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Wrong sequence or no credentials revoked.                                                      |
| 8      | Developing      | Partial chain; misses the new access key.                                                      |
| 14     | Proficient      | Full chain with revocation of every affected credential and evidence preserved.                |
| 20     | Excellent       | Distinguishes proven from assumed, covers reporting duties and gives measurable exit criteria. |

### Detection engineering

| Points | Level           | What it looks like                                                                                                      |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No change or wrong arithmetic.                                                                                          |
| 8      | Developing      | Suppresses noise blindly.                                                                                               |
| 14     | Proficient      | Correct precision before and after with a defensible rule.                                                              |
| 20     | Excellent       | States blind spots, adds a second signal such as secret read followed by key creation, and proposes tests for the rule. |

### Risk communication

| Points | Level           | What it looks like                                                                                                       |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | No decision.                                                                                                             |
| 6      | Developing      | Technical list with no priorities.                                                                                       |
| 10     | Proficient      | Clear decision with conditions, owners and dates.                                                                        |
| 15     | Excellent       | Quantifies what can be quantified, states assumptions and cost, and maps to a framework without overclaiming compliance. |

## Security capstone: Lotus Valley Clinic threat model, incident report and remediation plan

AIIRP-CAP · about 24 hours · 100 points

### Threat model and attack path

| Points | Level           | What it looks like                                            |
| ------ | --------------- | ------------------------------------------------------------- |
| 0      | Missing or poor | Missing or generic.                                           |
| 6      | Developing      | Diagram exists; path not connected to evidence.               |
| 10     | Proficient      | Boundaries, STRIDE threats and the actual path are shown.     |
| 15     | Excellent       | Also shows other paths with the same weakness and ranks them. |

### Timeline, analysis and evidence

| Points | Level           | What it looks like                                                                                                                                         |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Major events missing or invented.                                                                                                                          |
| 10     | Developing      | Main events listed with errors or no sources.                                                                                                              |
| 18     | Proficient      | Correct chain from lure to download, with sources and the legitimate vendor traffic excluded.                                                              |
| 25     | Excellent       | Also flags the later session-token use, the restart and rule deletion as evidence effects, log retention limits and the unproven link to the patient call. |

### Impact and notification

| Points | Level           | What it looks like                                                                                                                     |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No impact estimate or false legal claims.                                                                                              |
| 8      | Developing      | Vague impact; notices copy legal words.                                                                                                |
| 14     | Proficient      | Files and data categories identified; sound drafts with reporting time limits.                                                         |
| 20     | Excellent       | Dates volatile law, separates obligations in force from pending ones, and writes a patient notice in plain words with actions to take. |

### Remediation plan

| Points | Level           | What it looks like                                                                                                 |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | A wish list.                                                                                                       |
| 10     | Developing      | Sensible actions without order or checks.                                                                          |
| 18     | Proficient      | Containment first, expiring links and private bucket, phishing resistant MFA, owners and checks.                   |
| 25     | Excellent       | Realistic for one part-time IT person, includes cost assumptions, residual risk and what is deliberately not done. |

### Detection, playbook, ethics and writing

| Points | Level           | What it looks like                                                                            |
| ------ | --------------- | --------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Absent.                                                                                       |
| 6      | Developing      | Detections vague; report hard to follow.                                                      |
| 10     | Proficient      | Three testable detections, a usable playbook and a clear report.                              |
| 15     | Excellent       | Concise, blameless towards staff, thoughtful on health data and understandable to leadership. |

## Secure the Neem Tree Books member portal: risk, evidence and fixes

AIIRP-SEC-F · about 8 hours · 100 points

### Risk register and loss calculation

| Points | Level           | What it looks like                                                                                                        |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No register, or a generic list not tied to the portal.                                                                    |
| 8      | Developing      | Some risks, with asset, threat and vulnerability mixed up; calculation missing or wrong.                                  |
| 14     | Proficient      | At least eight sound risks with owners and a correct calculation; a few scores unexplained.                               |
| 20     | Excellent       | Every score is justified from the notes, priorities follow from the scores, and the cost decision states its assumptions. |

### Log analysis

| Points | Level           | What it looks like                                                                                           |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------ |
| 0      | Missing or poor | Wrong or no finding.                                                                                         |
| 8      | Developing      | Notices failures but cannot say what the pattern is or which account was affected.                           |
| 14     | Proficient      | Identifies password spraying, the compromised account and the export with the supporting rows.               |
| 20     | Excellent       | Also separates the ordinary mistyped passwords, states the limits of the log and says what to preserve next. |

### Permissions and hardening

| Points | Level           | What it looks like                                                                                  |
| ------ | --------------- | --------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Modes misread or no fixes.                                                                          |
| 6      | Developing      | Some problems found; fixes vague or too broad.                                                      |
| 10     | Proficient      | All main problems found with correct modes and owners.                                              |
| 15     | Excellent       | Also explains the setuid binary, the stale account in sudo and the secret that must now be rotated. |

### Phishing judgement

| Points | Level           | What it looks like                                                                        |
| ------ | --------------- | ----------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Guesses with no evidence.                                                                 |
| 6      | Developing      | Most obvious cases right; evidence thin; trusts authentication results blindly.           |
| 10     | Proficient      | All six judged correctly with specific evidence.                                          |
| 15     | Excellent       | Also explains lookalike domains, reply-to mismatch and the limits of SPF, DKIM and DMARC. |

### Fix plan for passwords, sessions and access

| Points | Level           | What it looks like                                                                                                         |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing or incorrect, for example proposing plain hashing.                                                                 |
| 6      | Developing      | Correct ideas, no order or effort.                                                                                         |
| 10     | Proficient      | Salted slow hashing, MFA, cookie attributes, individual accounts and a restore test, in a sensible order.                  |
| 15     | Excellent       | Order is justified by risk, includes migration of old hashes and removal of the HTTP page, and says how to check each fix. |

### Law, authorisation and communication

| Points | Level           | What it looks like                                                                                   |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Missing or invented legal claims.                                                                    |
| 6      | Developing      | Names laws without saying what they mean here.                                                       |
| 10     | Proficient      | Correct and practical: authorisation, reporting route and personal data duties.                      |
| 15     | Excellent       | Also dates volatile facts, separates what is in force from what is pending and says who must decide. |

## Saffron Cart: investigate, model the threats and fix

AIIRP-SEC-P · about 14 hours · 100 points

### Triage and ATT&CK mapping

| Points | Level           | What it looks like                                                                                                        |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Misses the main events.                                                                                                   |
| 8      | Developing      | Finds one or two events; mappings are guesses.                                                                            |
| 14     | Proficient      | Finds order enumeration, injection probing and the internal fetch with rows and sound mappings.                           |
| 20     | Excellent       | Also states confidence and gaps, for example that database queries are not logged, and what would settle each open point. |

### Threat model

| Points | Level           | What it looks like                                            |
| ------ | --------------- | ------------------------------------------------------------- |
| 0      | Missing or poor | No diagram or generic threats.                                |
| 6      | Developing      | Diagram without boundaries; threats not tied to elements.     |
| 10     | Proficient      | Boundaries correct and ten specific threats with mitigations. |
| 15     | Excellent       | Threats are prioritised and residual risks have named owners. |

### Code review and fixes

| Points | Level           | What it looks like                                                                                                                        |
| ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Few defects or wrong fixes such as filtering quotes.                                                                                      |
| 10     | Developing      | Finds injection but misses the ownership check or fetch control.                                                                          |
| 18     | Proficient      | Injection, access control, fetch, output encoding, error leakage and secret all fixed correctly.                                          |
| 25     | Excellent       | Fixes are deny by default, handle redirects and name resolution for the fetch, include tests, and say the exposed secret must be rotated. |

### Cloud access and vulnerability priority

| Points | Level           | What it looks like                                                                                                                |
| ------ | --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | Policy unchanged or ordering by CVSS alone without reasons.                                                                       |
| 8      | Developing      | Removes some wildcards; ordering partly reasoned.                                                                                 |
| 14     | Proficient      | Narrow policy including the trust list, and an order that uses exploitation and exposure.                                         |
| 20     | Excellent       | Explains the privilege escalation path of the removed permissions and handles the unused component with a recorded justification. |

### Detection and response

| Points | Level           | What it looks like                                                                                                                 |
| ------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 0      | Missing or poor | No usable rule or plan.                                                                                                            |
| 8      | Developing      | Rules too broad; containment destroys evidence.                                                                                    |
| 14     | Proficient      | Two workable rules with false positives and an ordered plan.                                                                       |
| 20     | Excellent       | Rules state the data source and threshold with reasons, and the plan covers hashing of evidence, who decides and reporting duties. |
