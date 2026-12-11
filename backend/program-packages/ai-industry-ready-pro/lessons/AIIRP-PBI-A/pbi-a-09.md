---

id: pbi-a-09
title: A/B testing statistics for analysts
minutes: 90
prerequisites:

- Probability, mean and standard deviation
- Basic Python

outcomes:

- Calculate a two-proportion test and a confidence interval for the difference
- Calculate the sample size needed for a stated minimum detectable effect
- Diagnose invalid experiments such as sample ratio mismatch and early peeking
- Evaluate a result for practical significance and recommend a decision

---

## Core explanation

### Hypothesis tests, confidence intervals and sample size

An **A/B test** randomly assigns units (users, visits) to a control A and a variant B and compares a metric. Randomisation makes other causes balance out, so a difference can be attributed to the change.

The **null hypothesis** says there is no difference. A **p-value** is the probability, if the null were true, of a result at least as extreme as the one seen. It is **not** the probability that the null is true, and not the probability that B is better. You choose **alpha** (often 0.05) before the test. A **type I error** is a false alarm (declaring a difference that is not there); a **type II error** is a miss; **power** is 1 minus the type II rate, often set to 0.8.

For two conversion rates `p1` and `p2` with sizes `n1` and `n2`:

- pooled rate `p = (x1 + x2) / (n1 + n2)` and test statistic `z = (p2 - p1) / sqrt(p (1 - p)(1/n1 + 1/n2))`
- a 95 percent confidence interval for the difference uses the unpooled standard error `sqrt(p1(1-p1)/n1 + p2(1-p2)/n2)` times 1.96

A **confidence interval** is more useful than a yes or no: it shows the plausible sizes of the effect. If it includes 0, the data do not rule out no effect; if it includes values too small to matter, a "significant" result may not be worth shipping.

**Sample size** must be set before the test from the **baseline rate**, the **minimum detectable effect** (MDE, the smallest change worth acting on), alpha and power. A common approximation per group, for a difference in proportions, is

`n = (z_alpha/2 * sqrt(2 p_bar (1 - p_bar)) + z_beta * sqrt(p1(1-p1) + p2(1-p2)))^2 / (p2 - p1)^2`

with `z_alpha/2 = 1.96` and `z_beta = 0.84` for 80 percent power. Halving the effect needs roughly four times the sample.

Validity threats:

- **Sample ratio mismatch** (SRM): the observed split differs from the planned split more than chance allows. It signals a broken assignment or logging, so the result cannot be trusted. Check with a chi-square test.
- **Peeking**: stopping the first time p drops under 0.05 inflates false positives. Fix the sample size, or use a method designed for sequential looks.
- **Many metrics or segments**: some will look significant by chance. Name the primary metric in advance; a simple correction (Bonferroni) divides alpha by the number of tests.
- **Novelty effects**, interference between users, and a unit mismatch (randomising by user but analysing by visit).

### Planning the run

Write the plan down before the first user is assigned. State the unit of randomisation, which is usually the user and not the visit, so that one person always sees the same version. State the primary metric and one or two guardrail metrics that must not get worse, such as refunds, errors or page load time. Fix the minimum detectable effect from a business argument: what size of gain would justify the cost of building and keeping the change. From that, compute the sample size, and convert it to a duration using the real traffic. Run for whole weeks so that weekday and weekend behaviour are both included.

After the run, report in a fixed order: data quality and the sample ratio check first, then the primary metric with its confidence interval, then the guardrails, then the decision. If the result is inconclusive, say so and state what it would take to settle the question. An honest inconclusive result saves the next team from repeating the same underpowered test.

## Worked example

A checkout button test: A has 1,000 of 20,000 converting, B has 1,100 of 20,000.

```python runnable
from math import sqrt, erfc

x1, n1, x2, n2 = 1000, 20000, 1100, 20000
p1, p2 = x1 / n1, x2 / n2
p = (x1 + x2) / (n1 + n2)
z = (p2 - p1) / sqrt(p * (1 - p) * (1 / n1 + 1 / n2))
p_value = erfc(abs(z) / sqrt(2))
se = sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
low, high = (p2 - p1) - 1.96 * se, (p2 - p1) + 1.96 * se
print(f"A {p1:.2%}  B {p2:.2%}  z {z:.2f}  p {p_value:.4f}")
print(f"difference {p2 - p1:.2%}, 95% CI {low:.2%} to {high:.2%}")

base, target = 0.05, 0.055
pbar = (base + target) / 2
n = ((1.96 * sqrt(2 * pbar * (1 - pbar)) +
      0.8416 * sqrt(base * (1 - base) + target * (1 - target))) ** 2
     / (target - base) ** 2)
print(f"needed per group for 5.0% to 5.5%: {n:,.0f}")
```

Output:

```text
A 5.00%  B 5.50%  z 2.24  p 0.0249
difference 0.50%, 95% CI 0.06% to 0.94%
needed per group for 5.0% to 5.5%: 31,231
```

The result is "significant", yet each group had 20,000 against the 31,231 needed for 80 percent power. The interval runs from a tiny 0.06 points to 0.94 points. Also, if the team saw it early and stopped there, the p-value is not what it claims.

A sample ratio check for the plan of 50/50 when the counts are 20,000 and 19,000:

```python runnable
from math import erfc, sqrt

a, b = 20000, 19000
expected = (a + b) / 2
chi2 = (a - expected) ** 2 / expected + (b - expected) ** 2 / expected
p = erfc(sqrt(chi2 / 2))
print(f"chi2 {chi2:.1f}, p {p:.1e}")
print("investigate assignment" if p < 0.001 else "split is plausible")
```

Output:

```text
chi2 25.6, p 4.1e-07
investigate assignment
```

Many teams use a strict threshold such as 0.001 for SRM because a false alarm costs only an investigation.

## Common mistakes

- Reading `p = 0.03` as "97 percent chance B is better".
- Stopping early, then reporting the p-value as if the plan had been followed.
- Slicing until some segment wins.
- Ignoring practical value: a significant 0.02 point gain may not cover its cost.
- "Not significant" read as "no effect" when the sample was too small.

## How this is done in industry

An experiment is written down before it starts: hypothesis, unit of randomisation, primary and guardrail metrics (such as refunds or page load time), MDE, sample size, duration of at least one full weekly cycle, and the decision rule. After the run, analysts check SRM and data quality first, then the primary metric with its interval, then guardrails. The write-up states what was decided and why, including inconclusive results, so the organisation does not repeat them.

Failure patterns: an assignment bug that sends one browser mostly to B, a metric that counts bots, and a winner picked from twenty segments that never replicates. Pre-registration and an SRM check catch most of these.

## Check yourself

1. What does the p-value mean?
2. Your interval for the lift is -0.2 to 0.9 points. What can you say?
3. Why does halving the MDE roughly quadruple the sample?
4. What do you do when SRM is detected?

### Answers

1. The probability, under no true difference, of data at least this extreme.
2. The data are consistent with no effect and with a useful gain; it is inconclusive.
3. The sample is proportional to 1 over the effect squared.
4. Stop interpreting the result, find the assignment or logging fault, and rerun.

## Do this now

Change the worked code to A = 500 of 10,000 and B = 530 of 10,000 and read the interval. You know it worked if you can explain why the result is inconclusive.

## Practise it

Use the Power BI and Data Analytics lab, "Retail Sales challenge", to reason about whether a difference between two stores could be chance, and write the experiment plan in the Data Analytics with Power BI Advanced assignment.

## Further study

- NIST/SEMATECH e-Handbook of Statistical Methods: tests and confidence intervals for proportions
- Kohavi, Tang and Xu, Trustworthy Online Controlled Experiments (Cambridge University Press)
