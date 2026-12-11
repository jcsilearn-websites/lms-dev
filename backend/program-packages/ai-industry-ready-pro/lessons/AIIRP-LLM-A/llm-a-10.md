---

id: llm-a-10
title: AGI seminar 2: measuring capability claims
minutes: 90
prerequisites:

- Accuracy and confidence intervals at a basic level
- AGI seminar 1

outcomes:

- Analyse a benchmark claim for contamination, saturation and narrow scope
- Calculate the uncertainty of a benchmark score and of a difference between two models
- Design an evaluation that tests a capability claim more fairly

---

## Core explanation

### How capability claims are measured and where benchmarks mislead: contamination, saturation, narrow tasks

A **benchmark** is a fixed set of tasks with a scoring rule. It allows comparison, which is why it is used, and it measures only what it contains, which is why it misleads.

**Contamination** happens when test items, near copies or discussions of their answers are in the training data. The model may recall instead of solve. Researchers at Scale AI built GSM1k, a fresh set of school arithmetic problems matched in style and difficulty to the well known GSM8k. Some model families scored noticeably lower on the new set, by up to about 8 points, suggesting partial memorisation, while many strong models showed little gap and did generalise. The lesson is neither "scores are fake" nor "scores are fine": test on fresh data.

Signs and checks: items published before the training cut-off; the model completes a question from its first half; large drops after paraphrasing or changing numbers. Private held-out sets and regularly refreshed items reduce the risk.

**Saturation** happens when top scores approach the ceiling. Differences become smaller than the noise and the label errors in the test itself. A model at 98 percent and another at 99 may differ only in how they answer the faulty questions. A saturated test says nothing about harder abilities.

**Narrow tasks**: multiple-choice knowledge questions are cheap to grade and far from real work. Passing a medical question set does not show safe clinical behaviour, which involves asking for missing information, noticing urgency, and acting over time. This is a question of **construct validity**: does the test measure the thing the claim is about?

Other traps:

| Trap                                       | Effect                           |
| ------------------------------------------ | -------------------------------- |
| Different prompts or tools per model       | Compares harnesses, not models   |
| Best of many attempts reported             | Inflates the typical result      |
| Format sensitivity                         | Option order can change answers  |
| Judge model prefers long or familiar style | Biased grading                   |
| Many benchmarks run, good ones reported    | Selective reporting              |
| Optimising for the benchmark               | Score stops tracking the ability |

The last is **Goodhart's law**: a measure that becomes a target stops being a good measure.

**Statistics.** A score is an estimate. For accuracy _p_ on _n_ independent items, the standard error is about `sqrt(p(1-p)/n)`, and a rough 95 percent interval is the score plus or minus two standard errors. When two models answer the same items, compare **paired** results: count items only A got right (_b_) and items only B got right (_c_). The items where they agree tell you nothing about the difference. A simple test statistic (McNemar) is `(b - c)^2 / (b + c)`, and values above about 3.84 are significant at the 5 percent level.

**A better evaluation** of a claim: write the claim as a task with a success condition; use fresh or private items; run realistic multi-step tasks with the same tools for every system; repeat runs and report the typical case and the worst; include a human baseline measured the same way; report cost and time; and publish the failures.

Two cautions on the statistics. Items from one source or template are not independent, so the true uncertainty is wider than the formula says. And running twenty comparisons at the 5 percent level will, on average, produce about one "significant" result by chance, so state which comparison you planned before looking.

## Worked example

A fictional report says Model N scores 87 percent against Model M's 84 percent on a 200-item test.

```python runnable
from math import sqrt

n = 200
for name, p in (("M", 0.84), ("N", 0.87)):
    se = sqrt(p * (1 - p) / n)
    print(f"{name}: {p:.2f} +/- {1.96 * se:.3f}")

b, c = 14, 8   # items only N got right, items only M got right
print("difference in items:", b - c, "=", (b - c) / n)
print("McNemar statistic:", round((b - c) ** 2 / (b + c), 2))

items = ["What is 17+25?", "A train travels 60 km in 2 hours. Speed?"]
training = "... practice: a train travels 60 km in 2 hours. speed? answer 30 ..."
for item in items:
    print(item.lower() in training, "-", item)
```

Output:

```text
M: 0.84 +/- 0.051
N: 0.87 +/- 0.047
difference in items: 6 = 0.03
McNemar statistic: 1.64
False - What is 17+25?
True - A train travels 60 km in 2 hours. Speed?
```

The intervals are about plus or minus 5 points, far wider than the 3-point gap. The paired statistic of 1.64 is below 3.84, so this test cannot show N is better. The last lines are a crude overlap check: one item appears verbatim in the training text. Real checks also catch paraphrases, which exact matching misses.

A claim review for "our model reasons like a graduate engineer":

| Check     | Finding in the fictional report | Needed                        |
| --------- | ------------------------------- | ----------------------------- |
| Freshness | Public questions from 2023      | New items                     |
| Breadth   | One subject                     | Several, with design tasks    |
| Runs      | One                             | Repeats with spread           |
| Baseline  | None                            | Students under the same rules |
| Tools     | Not stated                      | Same tools for all            |

To make the fictional claim testable you also need to know how many items would settle it. A 3 point gap with intervals of 5 points calls for several times more items, because the interval shrinks with the square root of the count: four times the items halves it. At 800 items the interval for 87 percent is about plus or minus 2.3 points. A larger set helps only if the new items are fresh and cover the claimed ability; 800 near copies of one template behave much like a far smaller set. State the sample size, the item source and the planned comparison before running anything, and publish them with the result.

## Common mistakes

- Reading a leaderboard rank as a measure of usefulness for your task.
- Comparing scores computed with different prompts or settings.
- Ignoring the interval and celebrating a one-point gain.
- Assuming contamination explains every high score. It is a hypothesis to test.
- Using only a model to grade a model, with no human check.

## How this is done in industry

Teams treat public benchmarks as a first filter and decide on a **private evaluation** built from their own tasks, refreshed over time and kept out of prompts and training data. Before release, they compare candidates on identical harnesses, with several runs, and look at failures by category. A typical failure pattern is **evaluation leakage**: examples from the test set are copied into the prompt as demonstrations, the score jumps, and production quality does not move. Keep a sealed set that only the release process reads.

## Check yourself

1. Why is a paired comparison better than comparing two intervals?
2. A benchmark has 3 percent wrong labels and models score 97 and 98. What can you conclude?
3. How would you test for contamination of a public maths set?

### Answers

1. It uses only the items where the models differ, removing the noise from item difficulty shared by both.
2. Very little: the gap is within the label error, and the set is saturated.
3. Write matched fresh problems, or change names and numbers, and compare; a large drop on the variants suggests memorisation or surface pattern use.

## Do this now

Change `b, c` to 24 and 8 and rerun. Report whether the difference is now significant, and how many items out of 200 the gap is. You succeed when your statistic exceeds 3.84.

## Practise it

Use the "Prompt Arena" to see how a score changes across hidden cases, and put a short evaluation design in the LLM Advanced assignment.

## Further study

- [A Careful Examination of Large Language Model Performance on Grade School Arithmetic](https://arxiv.org/abs/2405.00332)
- [On the Measure of Intelligence](https://arxiv.org/abs/1911.01547)
- Datasheets for Datasets (Gebru and others).
