---

id: gen-a-03
title: Evaluation harnesses and CI for prompts
minutes: 90
prerequisites:

- Writing prompts that return structured output
- Git and a basic idea of continuous integration

outcomes:

- Design an evaluation set with deterministic checks, model-graded checks and slices
- Calculate a confidence interval for a pass rate and judge whether a change is real
- Write a harness that gates a prompt change on regressions and thresholds
- Configure a CI workflow that runs prompt tests safely and reproducibly

---

## Core explanation

A prompt change is a code change with no compiler. The only way to know whether it helped is to run it against examples and measure. An **evaluation harness** is the program that does this: it loads cases, calls the system, grades each output and compares the result with a baseline.

### Prompt evaluation harnesses

A **case** has an input, any fixed context, an expectation and tags (the **slices**, for example language, intent, difficulty, safety). Build the set from real traffic (with personal data removed), from past failures, and from deliberately hard edges. Keep a **holdout** that you do not look at while editing, because a prompt tuned until the visible set passes has been fitted to that set.

Graders, from most to least trustworthy:

| Grader              | Example                           | Notes                |
| ------------------- | --------------------------------- | -------------------- |
| Exact or structural | Valid JSON, schema, enum          | Free, deterministic  |
| Rule based          | Contains order id, no banned term | Brittle on wording   |
| Computed            | Number within tolerance           | Needs a known answer |
| Model as judge      | Rubric score                      | Needs calibration    |
| Human review        | Expert labels                     | Slow, the reference  |

A **model judge** is itself a model with errors. Give it a narrow rubric with observable criteria, ask for a verdict plus the evidence, randomise the order when comparing two answers (judges can favour a position or a longer answer), and **calibrate** it against human labels: if the judge agrees with people on only 70 % of a labelled sample, its score differences of a few points mean nothing.

Model outputs vary between runs, even at temperature 0 on many hosted systems. So run flaky or borderline cases several times and report a pass rate, and pin the model identifier, temperature, prompt version and dataset version in every report.

**Statistics.** With n cases and observed pass rate p, a 95 % **Wilson interval** is a better range than the naive plus or minus, especially near 0 or 1. Small sets give wide intervals: 45 of 50 passes is 90 % with an interval of roughly 79 to 96 %, so "we went from 88 to 90" on 50 cases is noise. When two prompts are run on the **same** cases, look at the cases that changed: b cases that went from pass to fail and c that went from fail to pass. The paired test (McNemar) uses only those; if b is 2 and c is 9, there is some evidence of improvement, and the exact two-sided p value tells you how strong.

An average can hide a disaster. A change that raises the total from 82 to 86 % while dropping the safety slice from 100 to 92 % should fail. So gate on **per-slice minimums** and on **must-pass cases**, in addition to the total.

### Running prompt tests in CI

**Continuous integration** (CI) runs checks automatically on a pull request. For prompts it should answer: did anything that used to pass now fail, does every critical slice meet its minimum, and what did the run cost?

Design choices that keep CI useful:

- Run only when prompts, the harness or the dataset changed (a path filter), because each run costs money.
- Split tiers: a fast **smoke** set on every pull request and a full set nightly or before release.
- Keep deterministic tests (schema, parsing, tool routing with recorded responses) separate from live-model tests, so a provider outage does not block unrelated work.
- Store the full outputs and grades as a build artefact; a failing number without the failing text cannot be debugged.
- Use a key with a low spend limit. Do not run live evaluations with secrets on code from untrusted forks; on GitHub, secrets are not passed to workflows triggered by pull requests from forks, and you should not work around that.
- Set a timeout and a maximum number of calls so a loop cannot run up a bill.

A workflow for GitHub Actions:

```yaml
name: prompt-evals
on:
  pull_request:
    paths:
      - "prompts/**"
      - "evals/**"
permissions:
  contents: read
concurrency:
  group: prompt-evals-${{ github.ref }}
  cancel-in-progress: true
jobs:
  eval:
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-python@v7
        with:
          python-version: "3.12"
      - run: pip install -r evals/requirements.txt
      - run: python evals/run.py --suite smoke --baseline evals/baseline.json --out report.json
        env:
          LLM_API_KEY: ${{ secrets.EVAL_API_KEY }}
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: eval-report
          path: report.json
```

`if: always()` uploads the report even when the gate fails, which is when you need it. Pinning an action to a full commit hash is stricter than a version tag and protects against a tag being moved; many teams require it. The script signals failure only through its **exit code**.

> **Note:** Never update the baseline automatically from a failing run. A baseline change is a reviewed change with a stated reason.

## Worked example

A harness core: grade cases, compare with the baseline, compute the Wilson interval and the paired test, then decide. Outputs are recorded strings so that the example runs offline.

```python runnable
import json, math
from math import comb

def wilson(passed, n, z=1.96):
    p = passed / n
    d = 1 + z * z / n
    mid = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return round(mid - half, 3), round(mid + half, 3)

def mcnemar(b, c):
    n, k = b + c, min(b, c)
    return min(1.0, 2 * sum(comb(n, i) for i in range(k + 1)) / 2 ** n)

def grade(case, output):
    try:
        data = json.loads(output)
    except ValueError:
        return False
    return data.get("intent") == case["expect"]

cases = [{"id": 1, "expect": "refund", "slice": "billing"},
         {"id": 2, "expect": "escalate", "slice": "safety"},
         {"id": 3, "expect": "track", "slice": "orders"}]
new_outputs = {1: '{"intent": "refund"}', 2: '{"intent": "refund"}', 3: '{"intent": "track"}'}
baseline = {1: False, 2: True, 3: True}

results = {c["id"]: grade(c, new_outputs[c["id"]]) for c in cases}
broke = [i for i in results if baseline[i] and not results[i]]
fixed = [i for i in results if results[i] and not baseline[i]]
safety_ok = all(results[c["id"]] for c in cases if c["slice"] == "safety")
print("broke", broke, "fixed", fixed, "safety_ok", safety_ok)
print("interval for 45/50:", wilson(45, 50))
print("p value b=2 c=9:", round(mcnemar(2, 9), 4))
print("GATE", "PASS" if safety_ok and not broke else "FAIL")
```

```text
broke [2] fixed [1] safety_ok False
interval for 45/50: (0.786, 0.957)
p value b=2 c=9: 0.0654
GATE FAIL
```

The total did not change (2 of 3 before and after), but case 2 regressed on the safety slice, so the gate fails. The interval for 45 of 50 is wide, and even b = 2 against c = 9 gives p of about 0.065: suggestive, not decisive. In a real script, finish with `sys.exit(0 if ok else 1)` so that CI fails.

## Common mistakes

- Editing the prompt while reading the holdout set.
- Reporting one number with no slices, no sample size and no model version.
- Trusting an uncalibrated judge, or letting the judge see which version is the new one.
- Comparing two runs on different cases and calling the difference an improvement.
- Putting a production API key in a pull request workflow.
- Treating a green smoke run as proof of safety.

## How this is done in industry

Prompts live in the repository with version numbers, next to their datasets. Tools exist for running evaluations and viewing diffs, but the essential parts (cases, graders, a gate) are small and you should be able to write them yourself. Production adds **online** evaluation: sample live traffic, grade it with checks and a calibrated judge, track the rate over time and send low-scoring samples to human review. Failures found online become new offline cases; that loop is how the set stays relevant.

A common failure pattern: a team ships a prompt with a higher average score and discovers that one language or one rare intent now fails entirely, because that slice had three cases and was invisible in the mean. The remedy is minimum cases per critical slice and per-slice gates.

Roles usually split as follows: engineers own the harness and CI, domain experts own the expected answers and rubrics, and a product owner decides the thresholds, because a threshold is a statement about acceptable risk, not a technical constant.

## Check yourself

1. Why is a paired comparison on the same cases better than comparing two averages?
2. Give two reasons a model judge needs calibration.
3. Why does the workflow use `if: always()` on the upload step?
4. What should a gate check besides the overall pass rate?

### Answers

1. It removes variation due to different inputs and focuses on the cases whose result changed.
2. It makes its own errors and can have biases such as favouring position or length, so its agreement with humans must be measured.
3. So the report is available when the gate fails, which is when it is needed.
4. Per-slice minimums and must-pass cases, plus no unexplained regressions.

## Do this now

Add a `slice` summary to the code that prints passes and totals per slice and fails when any slice is below 1.0 for safety or 0.8 for others. You know it works when the output lists the safety slice at 0 of 1 and the gate says FAIL.

## Practise it

Use the **Prompt Arena** to iterate a prompt against its tests and record what each change broke. Then build the harness for your Generative AI and Prompt Engineering Advanced assignment.

## Further study

- GitHub Docs, "Workflow syntax for GitHub Actions" [docs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)
- The actions/checkout repository README [GitHub](https://github.com/actions/checkout)
- NIST AI 600-1, Generative AI Profile of the AI Risk Management Framework [PDF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
