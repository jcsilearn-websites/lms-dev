# Teaching notes: LLM and PaLM

For college faculty. Hours are lesson hours from the blueprint; lab and assignment time is extra. Facts about products and law are as of December 2026: check them before class.

## Foundation (AIIRP-LLM-F, 8 hours)

### Module 1: Tokens, embeddings and transformers (llm-f-01 to 03, 3 hours)

**Misconceptions to correct**
- A token is a word. It can be part of a word, a space plus a word, or punctuation.
- A high cosine score means the statement is true. "Refundable" and "not refundable" can be close.
- Attention weights explain why the model answered.
- The context window is memory. It is only what is sent in this request.

**Demonstrations**
- Run a BPE merge by hand on the board with a six-word list, then tokenise a new word.
- Compute cosine similarity for three two-dimensional vectors and rank them.
- Work one scaled dot-product attention example with a 2 x 2 matrix.

**Discussion prompts**
- Why might text in an Indian language cost more tokens than the same sentence in English?
- A chat history grows with every turn. Who pays for it, and what can be cut?

**Pacing.** One hour per lesson. Spend extra time on attention; students often copy the formula without knowing what the softmax does.

### Module 2: Training, model families and sampling (llm-f-04 to 06, 3 hours)

**Misconceptions to correct**
- The model learns from my chat while I use it. Weights change only in a training run.
- Preference tuning makes answers true. It optimises what raters prefer.
- PaLM is Google's current model. It was succeeded by Gemini and the PaLM API is retired.
- Temperature 0 guarantees identical output. Raising temperature makes the model smarter.

**Demonstrations**
- Sampling Lab: one prompt, change temperature only, then top-p only, and compare.
- Show a base-model style continuation beside an instruction-tuned answer (use a saved example if no base model is available).

**Discussion prompts**
- Open weights or closed API for a college helpdesk: which, and what decides it?
- Is "open-weights" the same as "open source"?

**Pacing.** Teach PaLM as history in 15 minutes; give the rest of llm-f-05 to choosing a model on your own test tasks.

### Module 3: Limitations, evaluation and API use (llm-f-07 to 08, 2 hours)

**Misconceptions to correct**
- Confident, fluent answers are probably right.
- Testing only answerable questions is enough. Refusal behaviour must also be measured.
- Every API error should be retried.

**Demonstrations**
- Ask about a fictional policy and show an invented answer, then repeat with the policy text supplied and "say if it is not there".
- Show retry with exponential backoff and jitter against a stub that returns 429, and a 401 that must not be retried. Use a fake key such as `FAKE-KEY-000`.

**Discussion prompts**
- Where should an API key live, and what do you do if it reaches a public repository?

**Pacing.** One hour each. Run the LLM Foundation assignment (about 8 hours) alongside Modules 2 and 3.

## Practitioner (AIIRP-LLM-P, 11.25 hours)

### Module 1: Retrieval-augmented generation (llm-p-01 to 03, 3.75 hours)

**Misconceptions to correct**
- Indexing a PDF is enough. Read a sample of chunks before trusting them.
- BM25 and cosine scores can be added. Fuse ranks (for example reciprocal rank fusion) or normalise first.
- A reranker can recover a document that was never retrieved.
- Fine-tuning is how to "teach the company documents".

**Demonstrations**
- RAG Lab: change chunk size and watch which questions fail.
- Compute hit@k, MRR and nDCG by hand for two ranked lists.

**Discussion prompts**
- A circular is withdrawn today. How does your index find out?
- A 10-page document and 50 users a day: do you need retrieval at all?

**Pacing.** 75 minutes each. llm-p-02 is the densest lesson; set the metric arithmetic as pre-work.

### Module 2: Fine-tuning, structured output and evaluation (llm-p-04 to 06, 3.75 hours)

**Misconceptions to correct**
- A valid JSON schema means correct values.
- The model executes tools. It proposes a call; your code validates and runs it.
- A few chat tries count as evaluation. An LLM judge needs no checking.

**Demonstrations**
- Validate a bad tool call, return the error to the model once, then stop.
- Judge the same pair of answers twice with the order swapped and compare.

**Discussion prompts**
- What would make LoRA worth its labelling and retraining cost?
- Your golden set score is 92 per cent. What can still be broken?

**Pacing.** Keep fine-tuning conceptual unless the college has GPUs; do not promise a training lab.

### Module 3: Cost, vector search and multimodal input (llm-p-07 to 09, 3.75 hours)

**Misconceptions to correct**
- Cache by question text only. The key needs user or permission scope and document version.
- An approximate index returns the exact nearest neighbours.
- A vision model reads numbers reliably.

**Demonstrations**
- Move a timestamp from the start to the end of a prompt and explain the effect on prefix caching.
- In PostgreSQL with pgvector, compare an exact search with an indexed one and measure recall.

**Discussion prompts**
- When is PostgreSQL enough, and what measurement would change your mind?

**Pacing.** 75 minutes each. Run the Practitioner assignment (about 14 hours) from Module 1 onwards.

## Advanced (AIIRP-LLM-A, 16.5 hours)

### Module 1: Agents, reasoning, compression and serving (llm-a-01 to 04, 6 hours)

**Misconceptions to correct**
- More autonomy is better. Compare with a fixed workflow first.
- A longer reasoning trace proves a correct answer.
- Model memory is only the weights. Add the KV cache and overhead.

**Demonstrations**
- Trace an agent loop on paper with a step limit and an approval gate before a payment.
- Estimate GPU memory for a stated model size, precision and batch.

**Discussion prompts**
- Which actions of a claims agent must never run without a person?

**Pacing.** 90 minutes each. Give memory arithmetic a second worked example.

### Module 2: Advanced RAG, security, governance and operations (llm-a-05 to 08, 6 hours)

**Misconceptions to correct**
- A stronger system prompt stops prompt injection.
- A faithful answer is a correct answer. Faithfulness only compares the answer with the retrieved text.
- All DPDP duties are already in force, or none matter yet. The DPDP Rules were notified in November 2025 with phased commencement; most fiduciary duties begin in May 2027.

**Demonstrations**
- Place an instruction inside a harmless fictional document and show why controls must sit outside the model.
- Fill a short model card together.

**Discussion prompts**
- Who is accountable when an assistant gives a customer wrong advice?

**Pacing.** Law lessons: state clearly that this is not legal advice. Red teaming only on the class's own test application, with written scope.

### Module 3: AGI seminar (llm-a-09 to 11, 4.5 hours)

This is critical reading, not engineering.

**Misconceptions to correct**
- There is one agreed definition of general intelligence.
- A high benchmark score shows general ability. Consider contamination, saturation and narrow tasks.
- A confident forecast is a fact.

**Demonstrations**
- Take one fictional capability claim and fill a table: what was measured, on what, by whom, what would disprove it.

**Discussion prompts**
- What evidence would change your view? What should an engineer entering work in 2027 practise?

**Pacing.** Run as seminars with reading beforehand. Mark reasoning, never the position taken.

## Syllabus summary for the Board of Studies

**LLM and PaLM** (DRAFT for the Board of Studies)

**Objectives**

1. Explain how large language models work and where they fail.
2. Build and evaluate retrieval-based and tool-using LLM applications.
3. Judge serving, safety, legal and capability claims with evidence.

**Course outcomes**

| Course      | CO  | Bloom level | Outcome                                                                                          |
| ----------- | --- | ----------- | ------------------------------------------------------------------------------------------------ |
| AIIRP-LLM-F | CO1 | understand  | Explain how large language models represent text, attend to context and generate output          |
| AIIRP-LLM-F | CO2 | apply       | Calculate token usage, similarity and sampling effects for a given request                       |
| AIIRP-LLM-F | CO3 | analyze     | Compare model families and diagnose hallucination and other limitations                          |
| AIIRP-LLM-F | CO4 | apply       | Call a model API with safe key handling, retries and error handling                              |
| AIIRP-LLM-P | CO1 | create      | Design a retrieval-augmented generation pipeline with justified chunking and retrieval choices   |
| AIIRP-LLM-P | CO2 | evaluate    | Choose between prompting, retrieval, fine-tuning and long context on quality, cost and risk      |
| AIIRP-LLM-P | CO3 | evaluate    | Evaluate an LLM system with golden sets, retrieval metrics and regression tests                  |
| AIIRP-LLM-P | CO4 | apply       | Implement structured output, tool calling, caching and vector search                             |
| AIIRP-LLM-A | CO1 | create      | Design agentic and advanced retrieval systems with explicit failure handling                     |
| AIIRP-LLM-A | CO2 | analyze     | Analyse serving, compression and test-time compute trade-offs with memory and latency arithmetic |
| AIIRP-LLM-A | CO3 | evaluate    | Assess an LLM application for security, legal and ethical risk and plan its operation            |
| AIIRP-LLM-A | CO4 | evaluate    | Evaluate claims about general intelligence and capability against the evidence offered           |

**Units and lesson hours** (lab and assignment time extra)

| Unit  | Level        | Title                                             | Hours |
| ----- | ------------ | ------------------------------------------------- | ----- |
| 1     | Foundation   | Tokens, embeddings and transformers               | 3     |
| 2     | Foundation   | Training, model families and sampling             | 3     |
| 3     | Foundation   | Limitations, evaluation and API use               | 2     |
| 4     | Practitioner | Retrieval-augmented generation                    | 3.75  |
| 5     | Practitioner | Fine-tuning, structured output and evaluation     | 3.75  |
| 6     | Practitioner | Cost, vector search and multimodal input          | 3.75  |
| 7     | Advanced     | Agents, reasoning, compression and serving        | 6     |
| 8     | Advanced     | Advanced RAG, security, governance and operations | 6     |
| 9     | Advanced     | AGI seminar                                       | 4.5   |
| Total |              |                                                   | 35.75 |

**Assessment scheme**: per level, module quizzes (8 to 10 questions, 20 attempts), an exit exam (30 questions, 45 minutes, 2 attempts, pass 60 per cent) and a rubric-marked assignment. A common final of 40 questions across the four domains (60 minutes, 1 attempt) and a capstone. Weightage of each part: to be fixed by the Board of Studies.

**References (by title)**

- Vaswani and others, Attention Is All You Need
- Sennrich, Haddow and Birch, Neural Machine Translation of Rare Words with Subword Units
- Ouyang and others, Training language models to follow instructions with human feedback
- Hu and others, LoRA: Low-Rank Adaptation of Large Language Models
- Liu and others, Lost in the Middle: How Language Models Use Long Contexts
- Malkov and Yashunin, Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs
- OWASP, Top 10 for Large Language Model Applications
- pgvector README
