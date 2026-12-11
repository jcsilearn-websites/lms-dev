# Teaching notes: Generative AI and Prompt Engineering

For college faculty. Hours are lesson hours from the blueprint; lab and assignment time is extra. Label every model output shown in class as illustrative; outputs differ between models and runs.

## Foundation (AIIRP-GEN-F, 6 hours)

### Module 1: How generation works and how to prompt (gen-f-01 to 03, 3 hours)

**Misconceptions to correct**
- The model searches the internet for the answer. Search, where present, is an added component.
- A grand role ("world-class expert") improves the answer more than saying who the reader is.
- One friendly example proves a prompt works.

**Demonstrations**
- Prompt Arena: build one prompt in steps, adding context, task, format and constraints.
- Zero-shot against few-shot on ten labelled examples, changing one thing per run.

**Discussion prompts**
- Why is a test input a bad few-shot example?

**Pacing.** One hour each. Half of gen-f-03 should be students iterating, not listening.

### Module 2: Other media, responsible use and productivity (gen-f-04 to 06, 3 hours)

**Misconceptions to correct**
- A diffusion model retrieves and cleans a stored picture. It starts from noise.
- Asking the same chatbot "is this true?" verifies the answer.
- AI-written text raises no copyright or disclosure question.
- A reference supplied by a chatbot exists.

**Demonstrations**
- Draw the forward (fixed, adds noise) and reverse (learned, removes noise) processes.
- Summarise a short passage with a "not" in it, then check numbers, conditions and negations.

**Discussion prompts**
- Write the class's AI-use disclosure. What must it say beyond "used AI"?

**Pacing.** Agree the academic-integrity rule here and apply it to every later assignment.

## Practitioner (AIIRP-GEN-P, 11.25 hours)

### Module 1: Reasoning, system prompts and templates (gen-p-01 to 03, 3.75 hours)

**Misconceptions to correct**
- "Think step by step" helps every task.
- The shown reasoning is a true record of how the answer was produced.
- The system prompt can enforce access control or limits.
- Schema-valid output is correct output.

**Demonstrations**
- Self-consistency by majority vote over five short, normalised answers.
- A template with variables and a category list that includes `other`.

**Discussion prompts**
- Which rules belong in the prompt and which in code?

**Pacing.** 75 minutes each.

### Module 2: Evaluation, injection and AI-assisted code (gen-p-04 to 06, 3.75 hours)

**Misconceptions to correct**
- The overall pass rate is enough. Look at which cases newly fail.
- Delimiters fully stop injection.
- Tests generated from the implementation prove it right.
- Every package a model suggests exists.

**Demonstrations**
- Guardian challenge in the Prompt Arena: attack and defend the class's own prompt.
- Review a short AI-written function with an off-by-one error and write the test that catches it.

**Discussion prompts**
- Indirect injection: which of your inputs are written by outsiders?

**Pacing.** Say before the injection lab that it is for the platform's practice challenge only.

### Module 3: Pipelines, multimodal prompting and automation (gen-p-07 to 09, 3.75 hours)

**Misconceptions to correct**
- One large prompt is simpler than separate steps.
- Image models read small digits and count reliably.
- Retrying is always safe. Without idempotency a customer may get the same message twice.

**Demonstrations**
- Draw trigger, steps, review queue and dead-letter handling for an invoice workflow.
- Ask for named fields from a sample image and check each against the original.

**Discussion prompts**
- Where must a person approve, and what do they need to see to approve well?

**Pacing.** 75 minutes each. Use only fictional documents and images without faces or ID cards.

## Advanced (AIIRP-GEN-A, 13.5 hours)

### Module 1: Agent patterns, context and evaluation harnesses (gen-a-01 to 03, 4.5 hours)

**Misconceptions to correct**
- Multi-agent is better than single-agent. Measure the single agent first.
- A bigger context is always better.
- The holdout set may be consulted while editing the prompt.

**Demonstrations**
- Compact a long conversation while pinning approvals, identifiers and numbers.
- A CI job outline that fails when a critical case regresses.

**Discussion prompts**
- When should an agent stop and ask? Base it on reversibility and impact, not stated confidence.

**Pacing.** 90 minutes each, about half hands-on.

### Module 2: Guardrails, synthetic data and red teaming (gen-a-04 to 06, 4.5 hours)

**Misconceptions to correct**
- A secret in the system prompt is safe if the prompt says not to reveal it.
- A model judging its own output is a guarantee.
- A thousand synthetic rows are a thousand ideas.
- A low attack success rate alone shows a good system; a system that refuses everything also scores low.

**Demonstrations**
- Take the user identity from the session, not from tool arguments.
- Count near-duplicates in a small generated set.

**Discussion prompts**
- What must a written red-team scope contain before anyone starts?

**Pacing.** Keep red teaming to the class's own test system. No harmful content is needed to teach the method.

### Module 3: Productising, return on investment and open models (gen-a-07 to 09, 4.5 hours)

**Misconceptions to correct**
- Every saved minute is saved money.
- A fallback model can be switched in untested.
- All models in one family share a licence.

**Demonstrations**
- A return calculation with made-up parameters including review time, rework and running cost; vary one assumption.

**Discussion prompts**
- Name a use case you would refuse to build and say why.

**Pacing.** Finish with a 10-minute student pitch per group if time allows.

## Syllabus summary for the Board of Studies

**Generative AI and Prompt Engineering** (DRAFT for the Board of Studies)

**Objectives**

1. Write, test and version prompts that do a stated job.
2. Verify generated work and use it honestly.
3. Design generative AI workflows with defences, evaluation and a costed case.

**Course outcomes**

| Course      | CO  | Bloom level | Outcome                                                                            |
| ----------- | --- | ----------- | ---------------------------------------------------------------------------------- |
| AIIRP-GEN-F | CO1 | understand  | Explain what generative models produce and where they fail                         |
| AIIRP-GEN-F | CO2 | apply       | Write and iterate prompts with role, context, task, format and constraints         |
| AIIRP-GEN-F | CO3 | evaluate    | Verify generated work and apply responsible-use and academic-integrity rules       |
| AIIRP-GEN-P | CO1 | create      | Design prompt templates and structured outputs for a software pipeline             |
| AIIRP-GEN-P | CO2 | evaluate    | Evaluate and version prompts against test sets                                     |
| AIIRP-GEN-P | CO3 | analyze     | Analyse prompt injection risks and apply layered defences                          |
| AIIRP-GEN-P | CO4 | apply       | Use generative AI in software and document work with review and testing            |
| AIIRP-GEN-A | CO1 | create      | Design agentic workflows and context management for a stated problem               |
| AIIRP-GEN-A | CO2 | create      | Build evaluation harnesses, guardrails and red-team plans                          |
| AIIRP-GEN-A | CO3 | evaluate    | Evaluate a generative AI product for cost, failure design and return on investment |

**Units and lesson hours** (lab and assignment time extra)

| Unit  | Level        | Title                                              | Hours |
| ----- | ------------ | -------------------------------------------------- | ----- |
| 1     | Foundation   | How generation works and prompting                 | 3     |
| 2     | Foundation   | Other media, responsible use and productivity      | 3     |
| 3     | Practitioner | Reasoning, system prompts and templates            | 3.75  |
| 4     | Practitioner | Evaluation, injection and AI-assisted code         | 3.75  |
| 5     | Practitioner | Pipelines, multimodal prompting and automation     | 3.75  |
| 6     | Advanced     | Agent patterns, context and evaluation harnesses   | 4.5   |
| 7     | Advanced     | Guardrails, synthetic data and red teaming         | 4.5   |
| 8     | Advanced     | Productising, return on investment and open models | 4.5   |
| Total |              |                                                    | 30.75 |

**Assessment scheme**: per level, module quizzes (8 to 10 questions, 20 attempts), an exit exam (30 questions, 45 minutes, 2 attempts, pass 60 per cent) and a rubric-marked assignment. A common final of 40 questions across the four domains (60 minutes, 1 attempt) and a capstone. Weightage of each part: to be fixed by the Board of Studies.

**References (by title)**

- Yao and others, ReAct: Synergizing Reasoning and Acting in Language Models
- Ho, Jain and Abbeel, Denoising Diffusion Probabilistic Models
- Rombach and others, High-Resolution Image Synthesis with Latent Diffusion Models
- NIST AI 600-1, Generative AI Profile
- OWASP Top 10 for LLM Applications 2025
- Google AI for Developers, Prompt design strategies
- OpenAI documentation, Structured model outputs
