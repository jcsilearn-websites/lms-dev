---

id: llm-f-07
title: Hallucination, limitations and basic evaluation
minutes: 60
prerequisites:

- Sampling and determinism
- Basic Python

outcomes:

- Explain the main causes of hallucination
- Analyse the limitations that affect a proposed LLM use
- Calculate simple evaluation measures on a small test set
- Evaluate an answer against its source and a written rubric

---

## Core explanation

### Hallucination and its causes

A **hallucination** is output that is fluent and plausible but false or unsupported: an invented citation, a function that does not exist, a wrong date stated with confidence. Two useful labels: a **factuality** error disagrees with the real world; a **faithfulness** error disagrees with, or goes beyond, the material the model was given.

Causes include:

- The model is trained to produce likely text, not to check truth. Rare facts are learned weakly, but the model can still write a fluent sentence about them.
- Training data has errors, gaps and contradictions, and a **knowledge cutoff**.
- Training and evaluation that reward an answer over "I do not know" encourage guessing.
- A prompt with a false premise ("Why did the college cancel exams?") invites the model to explain something that did not happen.
- In retrieval systems, the right passage may be missing, so the model fills the gap from memory.
- Sampling can pick a less likely, wrong continuation.

Hallucination can be reduced but not removed. Useful measures: give the model the relevant source text, ask it to cite the passage, allow and reward "not found", check facts and code with external tools, and keep a person responsible where errors are costly.

### Limitations of LLMs

Plan for these before you design:

- **Knowledge is dated** and there is no live access unless a tool or retrieval supplies it.
- **Arithmetic and counting** can fail; use code or a calculator for exact numbers.
- **Reasoning is uneven**: success on one problem does not guarantee success on a similar one.
- **No built-in access control.** Whatever you put in the context can appear in the answer.
- **Instructions and data share one channel.** Text inside a document can try to redirect the model (**prompt injection**). Treat retrieved and user text as untrusted and limit what the model is allowed to do.
- **Bias** from training data can affect outputs about people.
- **Non-determinism** and model changes make behaviour drift.

A model's stated confidence is not a reliable probability.

### Basic evaluation of answers

Evaluation starts with a **test set**: real questions, the correct answer or source passage, and some questions that **cannot** be answered from your material. Decide what you will measure before you look at outputs:

- **Correctness**: does it match the reference?
- **Faithfulness (groundedness)**: is every claim supported by the supplied source?
- **Relevance**: does it answer the question asked?
- **Refusal behaviour**: does it say "not found" when it should, and answer when it can?
- **Safety and format**: no forbidden content, correct structure.

Exact-match scoring works for labels and numbers. For free text, people use a **rubric** with defined levels. Using another model as a judge is possible but must be checked against human ratings. One run is weak evidence; repeat runs and report both the score and the number of cases.

## Worked example

A fictional help desk assistant was tested on 10 questions. Six can be answered from its documents and four cannot.

| Group        | Questions | Result                                   |
| ------------ | --------- | ---------------------------------------- |
| Answerable   | 6         | 5 answered, 1 refused; 4 answers correct |
| Unanswerable | 4         | 2 refused, 2 answered                    |

```python runnable
# (id, answerable from the documents, system answered, answer correct)
results = [
    ("q1", True, True, True), ("q2", True, True, True), ("q3", True, True, False),
    ("q4", True, False, False), ("q5", True, True, True), ("q6", False, False, True),
    ("q7", False, True, False), ("q8", False, False, True), ("q9", True, True, True),
    ("q10", False, True, False),
]
answerable = [r for r in results if r[1]]
unanswerable = [r for r in results if not r[1]]
answered = [r for r in results if r[2]]

correct_on_answerable = sum(r[3] for r in answerable)
correct_refusals = sum(not r[2] for r in unanswerable)
wrong_but_answered = sum(r[2] and not r[3] for r in results)

print(f"accuracy on answerable: {correct_on_answerable}/{len(answerable)}")
print(f"correct refusals:       {correct_refusals}/{len(unanswerable)}")
print(f"wrong answers shown:    {wrong_but_answered}/{len(answered)}")
```

Output:

```text
accuracy on answerable: 4/6
correct refusals:       2/4
wrong answers shown:    3/7
```

Here accuracy on answerable questions is 4/6 (about 67 percent), only half of the unanswerable questions were refused, and 3 of the 7 answers shown to users were wrong. A single "accuracy" figure would hide that last fact.

Now judge one answer against its source.

```text
Source: "Late fee of Rs 100 per day applies after 10 July."
Question: What is the late fee and is it capped?
Answer (illustrative output): "The late fee is Rs 100 per day after
10 July, capped at Rs 2,000."
```

The first claim is supported. The cap is not in the source, so the answer is **not fully faithful**, even if a cap happens to exist. A rubric score of "partly supported" with the unsupported claim named is more useful than "wrong".

## Common mistakes

- Testing only questions the system can answer, so refusal behaviour is never measured.
- Judging by how confident or well written an answer sounds.
- Tuning the prompt on the same questions you report scores on. Keep a held-back set.
- Treating a citation as proof without opening the cited passage.

## How this is done in industry

Teams build an evaluation set from real, anonymised user questions, run it on every change to the prompt, model or documents, and review failures by category (retrieval miss, unsupported claim, wrong format). High-risk domains such as banking or medical advice add human review and clear escalation. A common failure pattern is shipping after a few impressive demo questions; users then ask the unanswerable ones and receive invented policies. Another is a model judge that favours long answers, which is found only when its scores are compared with people's.

## Check yourself

1. What is the difference between a factuality and a faithfulness error?
2. Why include unanswerable questions in a test set?
3. A system shows 8 answers and 6 of them are correct. What fraction of shown answers is wrong?
4. Give one control against prompt injection from a retrieved document.

### Answers

1. Factuality is about the real world; faithfulness is about the supplied source.
2. To measure whether the system admits it does not know instead of inventing.
3. 2 of 8, or 25 percent.
4. Limit the actions the model can take (for example, give it no tool that can change records) and check outputs in code; treat the document as data, not as instructions.

## Do this now

Write six test questions about your own college handbook: four answerable, with the exact sentence noted, and two not answerable. You know it worked when a classmate can grade answers using your notes and agrees with you.

## Practise it

In the "LLM Lab", use the RAG Lab: ask one answerable and one unanswerable question with "Try it" and check each citation against its chunk. Use your test set in the LLM and PaLM Foundation assignment.

## Further study

- OWASP, "Top 10 for Large Language Model Applications"
- Your model provider's evaluation guide
