# Assessment blueprint

DRAFT for the Board of Studies.

## Instruments

| Instrument                    | Questions               | Time          | Attempts | Pass         | Feedback                            |
| ----------------------------- | ----------------------- | ------------- | -------- | ------------ | ----------------------------------- |
| Module quiz                   | 8 to 10                 | not limited   | 20       | for practice | explanations shown at once          |
| Level exit exam               | 30 from a held-out pool | 45 minutes    | 2        | 60 per cent  | released as the institution decides |
| Final                         | 40 across four domains  | 60 minutes    | 1        | to be fixed  | after the window closes             |
| Level assignment and capstone | rubric, 100 points      | outside class | as set   | to be fixed  | marker comments                     |

Rules

- Exit pool questions never appear in a module quiz. Each level needs at least 36 of them, spread over its modules, so that the two attempts differ.
- Final: 10 questions from each of the four domains (a recommendation), from the capstone bank of at least 60.
- Quizzes are for learning: with 20 attempts and immediate explanations they should carry little or no weight.

## Module quizzes

| Course      | Module quiz sizes | Exit exam    | Assignment       |
| ----------- | ----------------- | ------------ | ---------------- |
| AIIRP-LLM-F | 9, 9, 8           | 30 questions | llm-f-assignment |
| AIIRP-LLM-P | 9, 9, 9           | 30 questions | llm-p-assignment |
| AIIRP-LLM-A | 10, 10, 9         | 30 questions | llm-a-assignment |
| AIIRP-GEN-F | 9, 9              | 30 questions | gen-f-assignment |
| AIIRP-GEN-P | 9, 9, 9           | 30 questions | gen-p-assignment |
| AIIRP-GEN-A | 9, 9, 9           | 30 questions | gen-a-assignment |
| AIIRP-PBI-F | 10, 9             | 30 questions | pbi-f-assignment |
| AIIRP-PBI-P | 10, 9, 9          | 30 questions | pbi-p-assignment |
| AIIRP-PBI-A | 10, 10, 9         | 30 questions | pbi-a-assignment |
| AIIRP-SEC-F | 9, 9, 8           | 30 questions | sec-f-assignment |
| AIIRP-SEC-P | 10, 10, 9         | 30 questions | sec-p-assignment |
| AIIRP-SEC-A | 10, 10, 9         | 30 questions | sec-a-assignment |

## Assignments and rubrics

Every criterion has four levels: Missing or poor, Developing, Proficient, Excellent. The full level descriptions and points are in the assignment files under `backend/program-packages/ai-industry-ready-pro/assignments/`. Mark each criterion by choosing the level whose description fits the evidence, then check the student can explain the work in a viva.


### llm-f-assignment: Support assistant feasibility study: tokens, cost, behaviour and safe calls

8 hours, 100 points.

| Criterion                | Level points     |
| ------------------------ | ---------------- |
| Tokenisation by hand     | 0 / 6 / 11 / 15  |
| Cost calculation         | 0 / 8 / 14 / 20  |
| Sampling study           | 0 / 6 / 11 / 15  |
| Hallucination audit      | 0 / 10 / 18 / 25 |
| Safe API calling         | 0 / 6 / 11 / 15  |
| Model choice and clarity | 0 / 4 / 7 / 10   |

### llm-p-assignment: Policy assistant for a bank: retrieval design, evaluation and cost

14 hours, 100 points.

| Criterion                         | Level points     |
| --------------------------------- | ---------------- |
| Ingestion, versions and access    | 0 / 8 / 14 / 20  |
| Retrieval evidence                | 0 / 8 / 14 / 20  |
| Approach selection and cost       | 0 / 6 / 11 / 15  |
| Output contract and evaluation    | 0 / 10 / 18 / 25 |
| Operation: data, storage, caching | 0 / 4 / 7 / 10   |
| Lab evidence, honesty and clarity | 0 / 4 / 7 / 10   |

### llm-a-assignment: Review and redesign of a claims agent: safety, serving, evaluation and governance

18 hours, 100 points.

| Criterion                                 | Level points     |
| ----------------------------------------- | ---------------- |
| Failure analysis and agent redesign       | 0 / 10 / 18 / 25 |
| Threat model and test plan                | 0 / 6 / 11 / 15  |
| Evaluation and serving arithmetic         | 0 / 8 / 14 / 20  |
| Governance and model card                 | 0 / 6 / 11 / 15  |
| LLMOps and incident readiness             | 0 / 6 / 11 / 15  |
| Critical reading, evidence and disclosure | 0 / 4 / 7 / 10   |

### gen-f-assignment: Prompt a library help assistant, check its answers and write a fair-use note

6 hours, 100 points.

| Criterion                      | Level points     |
| ------------------------------ | ---------------- |
| Prompt design                  | 0 / 10 / 18 / 25 |
| Checking and evidence          | 0 / 10 / 18 / 25 |
| Iteration                      | 0 / 8 / 14 / 20  |
| Responsible use                | 0 / 8 / 14 / 20  |
| Lab evidence and communication | 0 / 4 / 7 / 10   |

### gen-p-assignment: A tested extraction and summary pipeline that resists injected instructions

12 hours, 100 points.

| Criterion                      | Level points     |
| ------------------------------ | ---------------- |
| Gold set and specification     | 0 / 6 / 11 / 15  |
| Prompt, schema and validation  | 0 / 10 / 18 / 25 |
| Evaluation and versioning      | 0 / 10 / 18 / 25 |
| Injection defence              | 0 / 10 / 18 / 25 |
| Lab evidence and communication | 0 / 4 / 7 / 10   |

### gen-a-assignment: Design, evaluate and red-team a support agent, and decide whether to ship the new version

16 hours, 100 points.

| Criterion                   | Level points     |
| --------------------------- | ---------------- |
| Architecture and context    | 0 / 8 / 14 / 20  |
| Guardrails                  | 0 / 8 / 14 / 20  |
| Harness and analysis        | 0 / 10 / 18 / 25 |
| Synthetic data and red team | 0 / 10 / 18 / 25 |
| Decision and communication  | 0 / 4 / 7 / 10   |

### pbi-f-assignment: Clean, model and report a grocery chain's year of sales

8 hours, 100 points.

| Criterion                   | Level points     |
| --------------------------- | ---------------- |
| Cleaning and reconciliation | 0 / 12 / 21 / 30 |
| Data model                  | 0 / 8 / 14 / 20  |
| Measures                    | 0 / 8 / 14 / 20  |
| Report and story            | 0 / 8 / 14 / 20  |
| Lab evidence and integrity  | 0 / 4 / 7 / 10   |

### pbi-p-assignment: A sales versus target model with time intelligence, row-level security and tuning

14 hours, 100 points.

| Criterion                           | Level points     |
| ----------------------------------- | ---------------- |
| Reconciliation and model            | 0 / 10 / 18 / 25 |
| DAX                                 | 0 / 12 / 21 / 30 |
| Row-level security                  | 0 / 8 / 14 / 20  |
| Performance and service             | 0 / 6 / 11 / 15  |
| Report, lab evidence and disclosure | 0 / 4 / 7 / 10   |

### pbi-a-assignment: A governed bank analytics model: refresh design, project format and an A/B decision memo

16 hours, 100 points.

| Criterion                                 | Level points     |
| ----------------------------------------- | ---------------- |
| Model and data quality                    | 0 / 8 / 14 / 20  |
| Scale, refresh and lifecycle              | 0 / 10 / 18 / 25 |
| A/B analysis                              | 0 / 10 / 18 / 25 |
| Decision and governance                   | 0 / 8 / 14 / 20  |
| Verification, lab evidence and disclosure | 0 / 4 / 7 / 10   |

### sec-f-assignment: Secure the Neem Tree Books member portal: risk, evidence and fixes

8 hours, 100 points.

| Criterion                                   | Level points    |
| ------------------------------------------- | --------------- |
| Risk register and loss calculation          | 0 / 8 / 14 / 20 |
| Log analysis                                | 0 / 8 / 14 / 20 |
| Permissions and hardening                   | 0 / 6 / 10 / 15 |
| Phishing judgement                          | 0 / 6 / 10 / 15 |
| Fix plan for passwords, sessions and access | 0 / 6 / 10 / 15 |
| Law, authorisation and communication        | 0 / 6 / 10 / 15 |

### sec-p-assignment: Saffron Cart: investigate, model the threats and fix

14 hours, 100 points.

| Criterion                               | Level points     |
| --------------------------------------- | ---------------- |
| Triage and ATT&CK mapping               | 0 / 8 / 14 / 20  |
| Threat model                            | 0 / 6 / 10 / 15  |
| Code review and fixes                   | 0 / 10 / 18 / 25 |
| Cloud access and vulnerability priority | 0 / 8 / 14 / 20  |
| Detection and response                  | 0 / 8 / 14 / 20  |

### sec-a-assignment: Tamarind Mutual: secure an AI assistant, its cluster and its pipeline

18 hours, 100 points.

| Criterion                             | Level points     |
| ------------------------------------- | ---------------- |
| AI threat model and tool-layer design | 0 / 10 / 18 / 25 |
| Container and pipeline hardening      | 0 / 8 / 14 / 20  |
| Incident reconstruction and playbook  | 0 / 8 / 14 / 20  |
| Detection engineering                 | 0 / 8 / 14 / 20  |
| Risk communication                    | 0 / 6 / 10 / 15  |

### llm-capstone: Capstone: a consumer assistant with retrieval for an electricity distributor, design and evaluation report

24 hours, 100 points.

| Criterion                            | Level points     |
| ------------------------------------ | ---------------- |
| Requirements and release criteria    | 0 / 4 / 7 / 10   |
| Architecture and failure behaviour   | 0 / 8 / 14 / 20  |
| Prototype evaluation                 | 0 / 10 / 18 / 25 |
| Evaluation plan                      | 0 / 8 / 14 / 20  |
| Cost, latency, safety and law        | 0 / 6 / 11 / 15  |
| Decision, evidence and communication | 0 / 4 / 7 / 10   |

### gen-capstone: Capstone: a claim intake assistant with its prompt suite, evaluation harness and red-team report

24 hours, 100 points.

| Criterion                              | Level points     |
| -------------------------------------- | ---------------- |
| Requirements and criteria              | 0 / 4 / 7 / 10   |
| Prompt suite and controls              | 0 / 10 / 18 / 25 |
| Evaluation harness                     | 0 / 12 / 21 / 30 |
| Red-team report                        | 0 / 10 / 18 / 25 |
| Decision, operations and communication | 0 / 4 / 7 / 10   |

### pbi-capstone: Capstone: a secured and documented lending semantic model from messy data

24 hours, 100 points.

| Criterion                                 | Level points     |
| ----------------------------------------- | ---------------- |
| Data quality and reconciliation           | 0 / 8 / 14 / 20  |
| Model and measures                        | 0 / 12 / 21 / 30 |
| Security and privacy                      | 0 / 8 / 14 / 20  |
| Documentation                             | 0 / 8 / 14 / 20  |
| Report, memo, lab evidence and disclosure | 0 / 4 / 7 / 10   |

### sec-capstone: Security capstone: Lotus Valley Clinic threat model, incident report and remediation plan

24 hours, 100 points.

| Criterion                               | Level points     |
| --------------------------------------- | ---------------- |
| Threat model and attack path            | 0 / 6 / 10 / 15  |
| Timeline, analysis and evidence         | 0 / 10 / 18 / 25 |
| Impact and notification                 | 0 / 8 / 14 / 20  |
| Remediation plan                        | 0 / 10 / 18 / 25 |
| Detection, playbook, ethics and writing | 0 / 6 / 10 / 15  |

### industry-capstone: Industry simulation: build and secure an AI analytics assistant for a retail company

40 hours, 100 points.

| Criterion                          | Level points    |
| ---------------------------------- | --------------- |
| Data quality and semantic model    | 0 / 8 / 14 / 20 |
| Retrieval and assistant design     | 0 / 8 / 14 / 20 |
| Evaluation                         | 0 / 6 / 10 / 15 |
| Threat model and security controls | 0 / 8 / 14 / 20 |
| Governance, operation and cost     | 0 / 4 / 7 / 10  |
| Communication and demonstration    | 0 / 6 / 10 / 15 |

## Before running an exam

Check that the question bank is in place: a level cannot run its exit exam, nor the programme its final, without one.
