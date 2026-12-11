---

id: gen-p-01
title: Reasoning prompts
minutes: 75
prerequisites:

- Prompt anatomy (role, context, task, format, constraints)
- Basic Python

outcomes:

- Apply chain-of-thought and decomposition prompts to multi-step problems
- Calculate how majority voting over several samples changes the chance of a correct answer
- Compare chain-of-thought, self-consistency, step-back prompting and decomposition for a given task
- Evaluate the trust that a written reasoning trace deserves

---

## Core explanation

### Chain-of-thought and self-consistency

A language model produces its answer one token at a time, and each token can depend only on the text before it. If you demand the final number first, the model has to commit before it has written any intermediate work. **Chain-of-thought** (CoT) prompting asks for the intermediate steps before the answer, so that later tokens can use earlier results. The technique was described by Wei and colleagues in 2022, who showed gains on arithmetic, commonsense and symbolic reasoning tasks in large models.

There are two common forms. In **zero-shot** CoT you add an instruction such as "Work through the problem step by step, then give the final answer on its own line". In **few-shot** CoT you include one or more solved examples whose solutions show the steps you want.

As of December 2026, many vendors offer _reasoning_ or _thinking_ modes in which the model does intermediate work internally before replying. With such a model a hand-written step list often adds little, and a high-level instruction such as "check the edge cases before answering" is a better use of your words. Read the vendor's current guidance, and measure both variants on your own test set.

**Self-consistency** (Wang and colleagues, 2022) runs the same CoT prompt several times with sampling switched on (a temperature above zero), extracts only the final answer from each run, and returns the most frequent one. The idea is that there are often several correct routes to the right answer, while wrong routes tend to scatter into different wrong answers.

Suppose each sample is right with probability 0.6 and the errors are independent. The following code computes the chance that more than half of the samples are right.

```python runnable
from math import comb

def majority(p, n):
    need = n // 2 + 1
    return sum(comb(n, k) * p**k * (1 - p)**(n - k) for k in range(need, n + 1))

for n in (1, 3, 5, 9):
    print(n, round(majority(0.6, n), 3), round(majority(0.4, n), 3))
```

Output:

```text
1 0.6 0.4
3 0.648 0.352
5 0.683 0.317
9 0.733 0.267
```

Read the two columns together. Voting helps a model that is usually right and _hurts_ one that is usually wrong. Real samples from one model are also not independent: if the prompt is ambiguous or the model holds a false belief, all samples can agree on the same wrong answer. Agreement is evidence of stability, not proof of correctness. The price is roughly n times the output tokens and, unless you run the calls in parallel, n times the latency.

### Step-back prompting and decomposition

**Step-back prompting** (Zheng and colleagues, 2023) first asks a more general question, such as which principle or formula governs this kind of problem, and then solves the specific case using that answer. It helps when the model jumps into details and picks the wrong rule.

**Decomposition** splits one large task into smaller ones whose outputs feed forward. The research name for one form is _least-to-most prompting_: solve the easier subproblems first, then use their answers. In an application you usually implement decomposition in code, as a chain of separate calls. Each call has one job, an output you can check, and its own test cases. The cost is more calls and more places where a bad intermediate result can spread, so validate between steps.

| Technique        | Use when                               | Main cost          |
| ---------------- | -------------------------------------- | ------------------ |
| Chain-of-thought | Several steps in one problem           | Longer output      |
| Self-consistency | One short final answer, errors matter  | n times the calls  |
| Step-back        | Wrong rule or principle is chosen      | One extra step     |
| Decomposition    | Distinct sub-jobs, need checks between | Orchestration code |

### What a reasoning trace is worth

The written steps are useful for debugging, but they are not a faithful recording of how the model reached the answer. Turpin and colleagues (2023) added hidden biases to prompts, for example always placing the correct option first in the examples, and found that models followed the bias while writing plausible explanations that never mentioned it. Treat a trace as a claim to check, never as an audit log. If a decision must be explainable, compute it with explicit rules in code and use the model for the parts around it.

## Worked example

A college canteen problem, chosen so that you can check the answer by hand. A bill has three items at 80, 120 and 200 rupees. A 10 percent discount applies to the total, then 5 percent tax applies to the discounted amount. What is payable?

A direct prompt ("Answer with only the amount") gives the model no room to work. A CoT prompt:

```text
Compute the payable amount. First give the subtotal, then the discount,
then the taxable amount, then the tax. Put the final amount on the last
line as: ANSWER: <number with two decimals>

Items (rupees): 80, 120, 200
Discount: 10% of subtotal. Tax: 5% of the discounted amount.
```

Illustrative output:

```text
Subtotal = 80 + 120 + 200 = 400
Discount = 10% of 400 = 40
Taxable = 400 - 40 = 360
Tax = 5% of 360 = 18
ANSWER: 378.00
```

Because the final line has a fixed shape, code can extract it and also verify it. For self-consistency, parse the last line of each sample and vote. The five samples below are illustrative.

```python runnable
import re
from collections import Counter

samples = [
    "...\nANSWER: 378.00",
    "...\nANSWER: 378",
    "...\nANSWER: 380.00",
    "...\nANSWER: 378.00",
    "I am not sure.",
]

def final(text):
    found = re.findall(r"^ANSWER:\s*([0-9]+(?:\.[0-9]+)?)\s*$", text, re.M)
    return float(found[-1]) if found else None

answers = [final(s) for s in samples]
votes = Counter(a for a in answers if a is not None)
winner, count = votes.most_common(1)[0]
print("winner", winner, "votes", count, "of", len(samples))
print("unparsed", answers.count(None))

check = (80 + 120 + 200) * 0.9 * 1.05
print("independent check", round(check, 2))
```

Output:

```text
winner 378.0 votes 3 of 5
unparsed 1
independent check 378.0
```

Three points of design are visible. The values 378 and 378.00 are parsed to the same number, so formatting differences do not split the vote. The unparsed sample is counted and reported, not silently dropped. And where the problem is pure arithmetic, the last line shows that code can compute it exactly, which is cheaper and safer than five model calls.

A step-back version of a different task would first ask "What factors decide the time complexity of a recursive function?" and then "Using those factors, analyse this function". Keep the first answer in the context of the second call.

## Common mistakes

- Adding "think step by step" to a simple lookup or classification and paying for longer output with no gain.
- Voting over free-form text. Self-consistency needs a short, normalised final answer that can be compared exactly.
- Setting temperature to zero and then sampling five times; you mostly get the same reply and learn nothing.
- Treating five agreeing samples as verification.
- Showing the raw reasoning to end users as the official explanation of a decision.
- Decomposing into many calls without validating the output of each, so an early error is built upon.

## How this is done in industry

Teams start with the plainest prompt and a test set, then add a technique only if it improves the pass rate enough to justify tokens and latency. A typical pipeline decomposes work into extraction, calculation in code, and drafting, so that the model never does arithmetic that a program can do. Self-consistency is reserved for small numbers of high-value items, such as grading a borderline case before a human looks at it. Reasoning-capable models are often used with a budget or effort setting, and engineers record output tokens because internal reasoning is usually billed too (check your provider).

A recurring failure pattern: a team adds a long hand-written procedure to a prompt, the pass rate on the examples used to write it rises, and behaviour on other inputs gets worse because the model now follows the procedure where it does not fit. A held-out test set catches this.

## Check yourself

1. A model is right 40 percent of the time on a hard question type. Will majority voting over nine samples fix it?
2. Why does CoT often help a multi-step calculation?
3. When would you choose decomposition into separate calls over one CoT prompt?
4. The trace looks logical but you suspect the answer was influenced by the order of options. Can the trace rule this out?

### Answers

1. No. With independent errors and a binary right or wrong view, voting pushes the result further towards the more likely outcome, here the wrong one.
2. Intermediate results are written into the context, so later tokens can use them instead of the answer being committed at once.
3. When the sub-jobs are distinct, you want to validate or test each one, or one of them belongs in code.
4. No. Traces can omit the real influence. Reorder the options and run the test again.

## Do this now

In any chat model you are allowed to use, write a two-step word problem with a numeric answer you have computed yourself. Run it five times with a direct prompt and five times with a CoT prompt that ends in `ANSWER: <number>`. Tally correct answers for each. You are done when you have a two-row table and one sentence saying whether the difference is worth the extra output.

## Practise it

Use the LLM Lab (Sampling Lab) to see how temperature changes the spread of outputs, which decides whether self-consistency has anything to vote on. Then start the Generative AI and Prompt Engineering Practitioner assignment.

## Further study

- "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models", Wei and others: [arXiv 2201.11903](https://arxiv.org/abs/2201.11903)
- "Self-Consistency Improves Chain of Thought Reasoning in Language Models", Wang and others: [arXiv 2203.11171](https://arxiv.org/abs/2203.11171)
- "Take a Step Back", Zheng and others: [arXiv 2310.06117](https://arxiv.org/abs/2310.06117)
- "Language Models Don't Always Say What They Think", Turpin and others: [arXiv 2305.04388](https://arxiv.org/abs/2305.04388)
