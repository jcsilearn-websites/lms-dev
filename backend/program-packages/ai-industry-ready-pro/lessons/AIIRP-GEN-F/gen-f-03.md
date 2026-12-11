---

id: gen-f-03
title: Zero-shot, few-shot and iteration
minutes: 60
prerequisites:

- Prompt anatomy

outcomes:

- Compare zero-shot and few-shot prompting and choose between them for a task
- Write a few-shot prompt with consistent and varied examples
- Apply an iteration loop that scores a prompt against a fixed set of examples
- Analyse failed examples to decide the next change to a prompt

---

## Core explanation

### Zero-shot and few-shot prompting

A **zero-shot** prompt gives the instruction and the input, with no worked examples: "Classify this message as complaint, question or praise." A **few-shot** prompt also includes a handful of input and output pairs, so the model can copy the pattern. The idea became widely known from research on large language models showing that they can pick up a task from a few examples in the prompt, without any retraining (Brown and others, 2020). Nothing in the model's parameters changes; the examples only shape this one request.

Use zero-shot first when the task is common and the output format is simple. Add examples when:

- the categories have your own meaning (what counts as "urgent" in your college);
- the format is unusual or strict;
- edge cases matter, such as mixed language messages or an empty field;
- zero-shot results are inconsistent in style.

Examples have costs and risks. They use tokens on every call. The model may copy surface features: if every example is short, answers become short; if every positive example mentions "delivery", it may treat "delivery" as a signal. Choose examples that **vary** in length, wording and category, keep their layout **identical**, and cover at least one hard case. Do not use real student or customer data as examples; write fictional ones. Do not place your test messages inside the prompt as examples, or your score will measure memory of the prompt and not skill.

### Iterating on a prompt against examples

A prompt is a small piece of software, so improve it the way you debug code.

1. Write down the **success criteria** before you start, for example "label correct on at least 9 of 10 messages, output is one word".
2. Collect a **test set**: realistic inputs with the answer you expect, including awkward ones.
3. Run the prompt on all of them and record each output.
4. Look at the failures and find the shared cause.
5. Change **one** thing.
6. Run the whole set again and compare. Keep the change only if it helps and breaks nothing.

Why the whole set? A change that fixes one case often damages another, which is called a **regression**. Why one change at a time? Otherwise you cannot tell which edit helped. Keep each version with its score. Because outputs can vary between runs, repeat important runs, and use a low temperature for classification.

A test set of ten items is enough to learn the method and far too small to claim a percentage in public: one extra error moves the score by 10 points. Say "9 of 10 on our small set", not "90 % accurate".

## Worked example

Task: label messages to a fictional college helpdesk as `fees`, `exam` or `other`.

Version 1, zero-shot:

```text
Classify the student message as fees, exam or other. Reply with one word.
Message: <message>
```

Suppose the test set has six messages and the model's labels are as recorded below (illustrative output). The program scores them and lists the failures.

```python runnable
tests = [
    ("When is the last date to pay hostel dues?", "fees"),
    ("My hall ticket shows the wrong subject", "exam"),
    ("Can I get a revaluation?", "exam"),
    ("Revaluation fee payment failed", "fees"),
    ("Wifi is not working in block B", "other"),
    ("Need a bonafide certificate", "other"),
]
v1 = ["fees", "exam", "exam", "exam", "other", "exam"]
v2 = ["fees", "exam", "exam", "fees", "other", "other"]

def score(name, outputs):
    wrong = [(m, e, o) for (m, e), o in zip(tests, outputs) if e != o]
    print(f"{name}: {len(tests) - len(wrong)} of {len(tests)}")
    for message, expected, got in wrong:
        print(f"  expected {expected}, got {got}: {message}")

score("v1", v1)
score("v2", v2)
regressions = [m for (m, e), a, b in zip(tests, v1, v2) if a == e and b != e]
print("regressions:", regressions)
```

Output:

```text
v1: 4 of 6
  expected fees, got exam: Revaluation fee payment failed
  expected other, got exam: Need a bonafide certificate
v2: 6 of 6
regressions: []
```

The analysis of version 1 shows two causes. "Revaluation fee payment failed" mixes two topics: the real problem is the payment. "Bonafide certificate" is not an exam matter, but the model had no rule for documents. Version 2 adds one rule ("if money failed or is owed, choose fees") and two examples that are **not** in the test set:

```text
Classify the student message as fees, exam or other. Reply with one word.
If the message is mainly about money paid or owed, choose fees.

Message: Late fine was charged twice
Label: fees
Message: How do I get a transfer certificate?
Label: other

Message: <message>
Label:
```

Version 2 passes six of six with no regression. Strictly, this was two changes at once (a rule and examples). To learn which one mattered, run the rule alone and the examples alone. A result on six messages is a good sign and nothing more; add new messages that the prompt has never seen.

## Common mistakes

- Judging a prompt from one friendly example.
- Changing five things between runs.
- Putting test inputs in the prompt as examples.
- Examples that all have the same label, which pulls answers towards that label.
- Moving the target: editing the expected answer to match what the model said. Only change an expected answer if it was really wrong, and note why.

## How this is done in industry

Teams call this an **evaluation set** or golden set. It lives next to the prompt in the repository, grows whenever a real failure is found, and runs automatically before a change is released. A developer maintains the runner; a domain expert decides the expected answers. Where the answer is open-ended (a summary), checks combine rules in code, a human rubric, and sometimes a second model as a judge, which itself needs checking.

The trade-off is effort against confidence: writing good test cases takes time but saves repeated manual testing. A familiar failure pattern is a prompt "improved" after one complaint and shipped without rerunning old cases; the original problem is fixed and a different category now fails silently.

## Check yourself

1. When would you add examples to a zero-shot prompt?
2. Why must test messages not also be used as examples?
3. Your score rose from 7 of 10 to 8 of 10 but one previously correct case now fails. What should you do?

### Answers

1. When the task uses your own categories or format, or when zero-shot output is inconsistent; examples show the pattern.
2. The model could simply copy the answer shown, so the score would not reflect how it handles new inputs.
3. Treat it as a regression: inspect the broken case, adjust, and rerun all ten before keeping the change; the net gain alone hides a lost behaviour.

## Do this now

Write six test messages for a bus-pass helpdesk with expected labels `renewal`, `route` or `other`. Run a zero-shot prompt in any approved AI tool, score it, change one thing, and rerun. It worked if you have two scores and a one-line reason for the change.

## Practise it

In the AI Skills Lab, open "Prompt Arena" and take a transform challenge. Hidden cases are scored as well as the visible ones, so write a prompt that states the general rule instead of one that only fits the examples you can see. Compare your two best runs.

## Further study

- Language Models are Few-Shot Learners, Brown and others: [arXiv 2005.14165](https://arxiv.org/abs/2005.14165).
- Google AI for Developers, [Prompt design strategies](https://aistudio.google.com/docs/prompting-strategies).
