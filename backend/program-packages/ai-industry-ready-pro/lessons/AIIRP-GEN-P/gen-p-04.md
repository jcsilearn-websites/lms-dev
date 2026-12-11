---

id: gen-p-04
title: Prompt evaluation and versioning
minutes: 75
prerequisites:

- Templates, variables and structured output
- Basic probability and percentages

outcomes:

- Design a test set that covers normal, edge and adversarial inputs with checkable expectations
- Calculate pass rates and paired differences for two prompt variants
- Analyse whether an observed difference between variants is large enough to act on
- Configure a regression gate that records versions and blocks a worse prompt

---

## Core explanation

### Test sets and A/B comparison

"It looked good when I tried it" is not an evaluation. A **test set** is a fixed list of inputs, each with a way to judge the output. Build it before you tune the prompt, so the prompt does not decide what counts as success.

A useful set mixes:

- **Typical** inputs in roughly the proportion you expect in use.
- **Edge** inputs: empty, very long, two requests in one, mixed languages, spelling errors.
- **Cases that must be refused or deferred**, such as out-of-scope questions.
- **Hostile** inputs, for example text that tries to change the rules.
- **Past failures**. Every bug you fix becomes a case.

Judge each output with the cheapest reliable method:

| Grader          | Good for                             | Weakness                |
| --------------- | ------------------------------------ | ----------------------- |
| Code check      | Format, exact values, forbidden text | Blind to meaning        |
| Reference match | Labels, numbers                      | Needs a known answer    |
| Model as judge  | Tone, faithfulness                   | Can be wrong and biased |
| Human rating    | Final authority, new areas           | Slow, needs a rubric    |

If a model grades outputs, give it a narrow rubric, one criterion at a time, and compare its verdicts with human verdicts on a sample before you trust it.

An **A/B comparison** runs two variants, A (current) and B (candidate), on the **same inputs** with the same model and settings, changing one thing. Because the inputs are shared, compare case by case. Count the cases B fixes and the cases B breaks. Two variants with equal pass rates can differ on many cases.

Small test sets are noisy. With 20 cases, one case is 5 percentage points. For paired results, a simple check is the **sign test**: among the cases where A and B disagree, ask how likely such a split would be if each direction were equally likely. A large probability means you cannot tell the variants apart on this evidence. Model sampling adds noise too: run each case several times, or use low temperature, and report which you did.

Do not tune on all your cases. Keep a **held-out** part that you run rarely; otherwise you fit the prompt to the examples and learn nothing about new inputs.

### Versioning and regression testing of prompts

A prompt is code. Behaviour depends on more than the text, so a **version** records everything that can change the output: the template, the model identifier, parameters such as temperature, the output schema, any examples or tool definitions, and the test set version. Store them in the repository and give each release an identifier that is written into logs.

**Regression testing** reruns the test set after any change and compares with the stored baseline. Triggers include an edited prompt, a new model version, and a provider retiring a model. A **gate** states in advance what blocks a release, for example: the overall pass rate may not fall, no case tagged `critical` may fail, and cost per request may not rise by more than an agreed share. Deciding the rule beforehand stops people arguing a bad result into a release.

When the new version is live, keep the old one ready so you can switch back by configuration.

## Worked example

Twenty ticket-classification cases were run with prompt A and prompt B. The results below are made-up data for the exercise: 1 means pass.

```python runnable
from math import comb

A = [1,1,1,1,0,1,0,1,1,0,1,1,0,1,1,1,0,1,1,1]
B = [1,1,1,1,1,1,1,1,1,0,1,0,1,1,1,1,1,1,1,1]
critical = {0, 3, 11}

n = len(A)
fixed = [i for i in range(n) if not A[i] and B[i]]
broke = [i for i in range(n) if A[i] and not B[i]]
print("pass A", sum(A), "/", n, "pass B", sum(B), "/", n)
print("fixed", fixed, "broke", broke)

m = len(fixed) + len(broke)
k = max(len(fixed), len(broke))
p = min(1.0, 2 * sum(comb(m, i) for i in range(k, m + 1)) / 2**m)
print("two-sided sign test p =", round(p, 3))

bad = sorted(i for i in critical if not B[i])
gate = sum(B) >= sum(A) and not bad
print("critical failures", bad, "->", "RELEASE" if gate else "BLOCK")
```

Output:

```text
pass A 15 / 20 pass B 18 / 20
fixed [4, 6, 12, 16] broke [11]
two-sided sign test p = 0.375
critical failures [11] -> BLOCK
```

Read the result in order. B passes 90 percent against 75 percent, which looks like a clear win. But only five cases differ, and a 4 to 1 split would happen by chance more than one time in three, so the evidence is weak. More important, case 11, tagged critical, now fails. The gate blocks B. The right next step is to open case 11, understand the failure, adjust B, rerun the full set, and add more cases of that kind.

A version record for the candidate:

```yaml
id: ticket-classifier
version: 4
model: example-model-2026-09
temperature: 0
template: prompts/ticket_v4.txt
schema: schemas/ticket_v2.json
test_set: tests/tickets_v6.jsonl
baseline: results/v3.json
gate:
  min_pass_rate_vs_baseline: 0
  critical_failures_allowed: 0
```

The model name is invented. In your project, pin the exact identifier your provider publishes, not a moving alias, so that a silent change cannot alter behaviour without a version change.

## Common mistakes

- Choosing the test cases after seeing the outputs.
- Changing the prompt and the model in one step, so the cause is unknown.
- Reporting only the overall percentage and hiding which cases broke.
- Letting a model judge be the only grader and never checking it against people.
- Tuning until every case passes and having no held-out set.
- Keeping prompts in a database or console with no history.

## How this is done in industry

Teams keep a test file next to each prompt and run it in continuous integration on changes. Checks that cost nothing (format, forbidden strings) run on every commit; model calls and judge-based checks run on a schedule or before release, because they cost money and are not perfectly repeatable. Production samples, with personal data removed and under the organisation's data rules, feed new cases. Several open-source and commercial tools provide harnesses and dashboards; a small script and a table are enough to begin.

A common failure pattern is **silent model drift**: the application points at an alias, the provider updates what is behind it, and quality changes while the repository shows no commit. Pinned identifiers, scheduled regression runs and logged versions make this visible.

## Check yourself

1. Two variants each pass 17 of 20. Can they behave differently?
2. B fixes one case and breaks none out of 20. Is B proven better?
3. Why should a model identifier be part of the prompt version?
4. What is a held-out set for?

### Answers

1. Yes. They may fail on different three cases, so compare case by case.
2. No. One discordant case is very weak evidence (the sign test cannot go below 1.0 there). It may still be worth releasing if nothing breaks, but do not claim an improvement rate.
3. The same text can behave differently on another model, so a result without the model cannot be reproduced.
4. To estimate behaviour on inputs you did not use while editing the prompt.

## Do this now

Write eight test cases for a prompt that extracts a date from a message: two typical, two edge, one with no date, one with two dates, one hostile, one in another date style. Give each a pass condition. You are done when every condition could be checked by code or by a stranger without your help.

## Practise it

Use the Prompt Arena in the AI Skills Lab: change one thing in your prompt per submission and note which cases move. Then attach a test set with pass conditions to your Generative AI and Prompt Engineering Practitioner assignment.

## Further study

- Your model provider's official documentation on evaluation and on model deprecations
- NIST AI 600-1, Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile
- Any introductory statistics text, section on the sign test for paired data
