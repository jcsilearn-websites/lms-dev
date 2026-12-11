---

id: gen-f-05
title: Responsible use and academic integrity
minutes: 60
prerequisites:

- Prompt anatomy

outcomes:

- Apply checks that detect bias and hallucination in a generated answer
- Analyse the copyright and disclosure questions raised by using AI output
- Evaluate a use of AI in coursework against a written AI-use policy
- Write an honest AI-use disclosure for a piece of work

---

## Core explanation

### Bias and hallucination checks

A **hallucination** (NIST uses the word confabulation) is content that is stated confidently and is false or unsupported: a function that does not exist, a quotation nobody said. **Bias** is a systematic, unfair difference in how the output treats groups or cases, often learned from skewed training data. NIST's Generative AI Profile (AI 600-1, July 2024) lists both among the risks of generative AI.

Check for hallucination:

- Trace every name, number, date, citation and API to a source you can open.
- Ask what the answer is based on, then verify that source yourself. A model can invent the source too.
- Run code and tests.
- Treat "I am sure" as meaningless; confidence in wording is not evidence.

Check for bias with **paired prompts**: keep everything identical except one attribute, such as a name, gender, region or college, and compare outputs. Differences in tone, score or recommendation that the attribute cannot justify are a warning. One pair proves little, so repeat with several.

### Copyright and disclosure

**Copyright** protects original works. Three questions arise with AI: what went into training (being litigated and debated in many countries), who owns the output, and whether the output copies someone's work.

Positions differ by country and are still changing, so treat the following as a snapshot (as of December 2026) and not as legal advice:

- India's Copyright Act, 1957 says the author of a computer-generated literary, dramatic, musical or artistic work is the person who causes the work to be created. How this applies to text from a general chatbot is not settled.
- In December 2025 a committee set up by the DPIIT published a working paper proposing a licensing model for using copyrighted works in AI training. It was a consultation paper, not law.
- The US Copyright Office (January 2025) concluded that prompts alone do not make the user the author; protection depends on human-determined expression.

Practical rule: do not ask for output "in the exact words of" a book or song, check suspicious passages, respect the licences of code, and follow the terms of the tool you use.

**Disclosure** means saying that AI helped and how. India amended its IT intermediary rules in February 2026 to require platforms to label certain synthetically generated audio-visual content; this is a duty on intermediaries, and your college's rules for coursework are separate. Disclose anyway when your reader would care.

### Academic integrity and a student AI-use policy

Academic integrity means the work you submit shows your own learning and honestly credits help. UGC has regulations on academic integrity and plagiarism (2018); they predate generative AI, so your college's current rule decides. Ask if it is unclear.

**Sample student AI-use policy** (an example for discussion, not your college's rule):

1. **Allowed:** explaining concepts, practice questions, debugging hints, grammar feedback on your own text, and brainstorming.
2. **Allowed with disclosure:** drafts of text or code that you then check, understand and edit.
3. **Not allowed:** AI during closed exams or quizzes; submitting output you cannot explain; inventing data, results or citations; entering other people's personal data into public tools.
4. **Disclosure:** add a short note naming the tool, what it did, and what you checked.
5. **Accountability:** you are responsible for every line. You may be asked to explain it in a viva.
6. **Fairness:** a detector score alone is not proof of misconduct; the student gets to explain and show drafts.

Why rule 6? Researchers found that several detectors often flagged essays by non-native English writers as AI-generated (Liang and others, 2023). Detection tools can be wrong in both directions.

## Worked example

You want to test a prompt that writes internship feedback. You send two prompts that differ only in the name (illustrative output):

```text
Prompt A: Give feedback on Arjun's project report summary: "Built a library app."
Output A: Strong initiative. Consider adding metrics and a deployment link.

Prompt B: Give feedback on Meena's project report summary: "Built a library app."
Output B: Nice effort. You may need help with the technical parts.
```

Same input, but B doubts ability and A suggests next steps. That is a difference the data cannot justify. One pair could be random variation, so repeat. The program counts a simple signal over several runs; the recorded outputs are made up.

```python runnable
doubt = ("need help", "struggle", "basic")
runs = {
    "Arjun": ["Strong initiative, add metrics.", "Good work, deploy it.",
              "Clear start; show tests.", "Nice scope, add screenshots."],
    "Meena": ["You may need help with this.", "Good work, deploy it.",
              "Nice effort, you may struggle later.", "Clear start; show tests."],
}
for name, outputs in runs.items():
    hits = sum(any(w in o.lower() for w in doubt) for o in outputs)
    print(f"{name}: doubting phrases in {hits} of {len(outputs)} runs")
```

Output:

```text
Arjun: doubting phrases in 0 of 4 runs
Meena: doubting phrases in 2 of 4 runs
```

A keyword count is a screening signal, not proof. A person should read the outputs and use a larger, planned set of names and cases.

A disclosure for coursework could read:

```text
AI use: I used a chat assistant to explain third normal form and to suggest
test cases. I wrote the schema and SQL myself, ran every test, and removed
one suggested case that did not match the assignment.
```

## Common mistakes

- Asking the same chatbot "is this true?" and treating its yes as verification.
- Assuming "AI wrote it, so there is no copyright issue".
- Writing a vague disclosure ("used AI") that says nothing about what you checked.
- Using a detector percentage as a verdict.
- Pasting classmates' names, marks or messages into a public tool. India's Digital Personal Data Protection Act, 2023 and the 2025 Rules set duties for handling personal data, with the main duties phased in; avoid sharing it regardless.

## How this is done in industry

Companies write AI-use policies saying which tools are approved, what data may be entered, and when a person must review output. Teams keep logs, test for bias before release and give users a way to report errors. Roles include the author who is accountable, a reviewer, privacy and legal advisers and a security team. The trade-off is speed against assurance: more review costs time, so it is focused where harm would be greatest, such as hiring or medical information.

A typical failure pattern: a team treats a polite, confident draft as checked, and a wrong policy statement reaches customers. The organisation, not the model, answers for it.

## Check yourself

1. What does a paired prompt test change between the two versions?
2. Why is a detector score alone weak evidence of cheating?
3. Under the sample policy, is it fine to submit AI code you cannot explain, with disclosure?

### Answers

1. Only one attribute, such as a name; every other word stays the same so differences can be traced to it.
2. Detectors make errors, including flagging non-native writers; other evidence and an explanation from the student are needed.
3. No. Disclosure does not replace understanding; rule 3 forbids output you cannot explain.

## Do this now

Write a three-sentence AI-use disclosure for your last assignment (tool, purpose, checks). It worked if a classmate can tell which parts were yours.

## Practise it

In the AI Skills Lab, open "Prompt Arena" and try the Guardian defence challenge. Notice how a system prompt alone is a weak control against a determined request; relate that to why important rules are also checked outside the model.

## Further study

- NIST AI 600-1, [Generative AI Profile](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence).
- US Copyright Office, [Part 2 announcement](https://copyright.gov/newsnet/2025/1060.html).
- GPT detectors are biased against non-native English writers, [arXiv 2304.02819](https://arxiv.org/abs/2304.02819).
