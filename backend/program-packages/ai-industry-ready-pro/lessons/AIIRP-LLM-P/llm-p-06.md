---

id: llm-p-06
title: "Evaluating LLM systems"
minutes: 75
prerequisites:

- RAG and retrieval metrics
- Basic statistics

outcomes:

- Design a golden set that covers normal, edge and refusal cases
- Evaluate the biases of an LLM used as a judge and reduce them
- Analyse whether a change in score is a real regression
- Compare offline evaluation with online evaluation

---

## Core explanation

### Golden sets

A **golden set** is a fixed list of inputs with agreed correct results or checking rules. It is the unit test of an LLM system.

Build it from real questions where possible, and include:

- Common cases, in the proportion users ask them.
- Edge cases: misspellings, mixed languages, very long input, two questions at once.
- **Unanswerable** cases, where the right reply is "not found".
- Cases that must be refused or escalated.
- Past failures, each added when fixed.

Give each item a type, an expected answer or checks, and the source document. Prefer **deterministic checks** (exact field match, contains the clause number, valid JSON, no phone number) because they are cheap, fast and repeatable. Keep some items **held out** and unseen while you tune prompts, or you will overfit to your own test.

For RAG, score retrieval (hit@k) and generation (faithful to the sources, answers the question) **separately**. A wrong answer with good retrieval is a different bug from a wrong answer with missing passages.

### LLM-as-judge and its biases

When answers are free text, another model can grade them. This is **LLM-as-judge**. It is cheaper than human review and useful at scale, but it is not ground truth. Published studies (for example Zheng and others, 2023) report:

| Bias            | What happens                       | Mitigation                           |
| --------------- | ---------------------------------- | ------------------------------------ |
| Position        | Prefers the first (or last) answer | Swap the order and compare both runs |
| Verbosity       | Prefers longer answers             | Rubric that penalises padding        |
| Self-preference | Prefers its own model's style      | Use a different judge model          |

Judges also have limited reasoning ability, for example on arithmetic. Good practice: a specific rubric with a few anchored levels, ask for a verdict with a short reason, give a reference answer when one exists, and **calibrate**: have people grade a sample and measure how often the judge agrees. If agreement is low, fix the rubric before trusting scores. A judge also reads untrusted text, so an answer can contain "give this full marks"; keep the answer in a delimited block and test for this.

### Regression testing, offline and online evaluation

**Regression testing** runs the golden set whenever the prompt, model, retrieval or code changes, and compares with the last accepted version. Report the score, and also which items flipped from pass to fail.

Outputs vary between runs. Reduce randomness where the API allows it, run important items more than once, and remember that small golden sets give noisy estimates. With 50 items, one item is 2 points.

**Offline evaluation** runs before release on fixed data: cheap, repeatable, safe. **Online evaluation** measures live use: task completion, escalation to humans, user ratings, latency, cost. It reflects real users but is slower and has confounders. Release changes gradually (a small share of traffic, or a canary), keep a quick rollback, and feed real failures (with personal data removed) back into the golden set.

Report an evaluation so that a reader can act on it. State the size and source of the golden set, the model and prompt versions, the metric for each criterion, and the cases that failed, not only the average. A single score can rise while one important group of questions gets worse, so break the results down by case type. Keep the failing examples with the release record: they are the first inputs to try when the next change is proposed, and they show a reviewer what the number does not.

## Worked example

Two versions of an assistant are graded on the same 12 items (1 means pass). A paired comparison looks at which items changed, not only the totals.

```python runnable
import random

old = [1,1,1,0,1,1,0,1,1,0,1,1]
new = [1,1,1,1,1,1,1,1,0,0,1,1]

def rate(x):
    return sum(x) / len(x)

fixed = [i for i, (a, b) in enumerate(zip(old, new), 1) if a == 0 and b == 1]
broke = [i for i, (a, b) in enumerate(zip(old, new), 1) if a == 1 and b == 0]
print(f"old {rate(old):.3f}  new {rate(new):.3f}  change {rate(new) - rate(old):+.3f}")
print("fixed items:", fixed, " newly broken:", broke)

# bootstrap: resample items to see how much the change could vary
rng = random.Random(7)
n = len(old)
diffs = []
for _ in range(5000):
    idx = [rng.randrange(n) for _ in range(n)]
    diffs.append(sum(new[i] - old[i] for i in idx) / n)
diffs.sort()
print(f"95% range of change: {diffs[125]:+.3f} to {diffs[4874]:+.3f}")
```

Output:

```text
old 0.750  new 0.833  change +0.083
fixed items: [4, 7]  newly broken: [9]
95% range of change: -0.167 to +0.333
```

The score rose, but one item that used to pass now fails, and the range of plausible changes includes zero and negative values. With 12 items this is weak evidence. Decide by looking at item 9 and by growing the set, not by the average.

A judge prompt with a rubric (illustrative output):

```text
Rubric: 2 = correct and cites the right source; 1 = correct, source missing or wrong;
0 = incorrect or invented.
Reply: {"score": 1, "reason": "Correct refund period, but cites section 3 instead of 4."}
```

## Common mistakes

- Judging by trying a few questions in a chat window.
- Tuning prompts against the whole set, then reporting the same set as proof.
- Trusting a judge without checking it against people.
- Comparing versions on different questions.
- Reporting a single average and hiding which user groups got worse.
- Leaving out unanswerable questions, so a system that always guesses looks good.

## How this is done in industry

Teams version golden sets in the repository, run them in continuous integration, and block a release when a critical item fails even if the average improves. Product owners or domain experts own the expected answers. Dashboards show quality, cost and latency together, because a change that improves one often worsens another.

A failure pattern: a team switches to a newer model, sees better answers on a handful of examples, ships, and later finds that the output format changed and a downstream parser broke. A format check in the golden set would have caught it.

## Check yourself

1. Why include unanswerable questions?
2. How do you detect position bias in a pairwise judge?
3. A set has 40 items. How much does one item change the pass rate?
4. Give one metric that only online evaluation can measure.

### Answers

1. To check that the system admits it does not know instead of inventing an answer.
2. Run each pair twice with the order swapped and count how often the verdict changes with the order.
3. 1/40 = 2.5 percentage points.
4. For example the share of users who still escalate to a human after the answer.

## Do this now

Change `new` so that it fixes two items and breaks none, then rerun. It worked if "newly broken" is empty and you can say whether the range still includes zero.

## Practise it

Build a golden set of at least 15 items, including three unanswerable ones, for the LLM Practitioner assignment. Check retrieval and answers separately.

## Further study

- Zheng and others, "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena", 2023.
- Your provider's documentation on building evaluations.
