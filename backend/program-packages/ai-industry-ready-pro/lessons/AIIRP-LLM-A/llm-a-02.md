---

id: llm-a-02
title: Reasoning models and test-time compute
minutes: 90
prerequisites:

- Token generation and sampling
- Basic probability

outcomes:

- Explain how reasoning models differ from standard chat models
- Calculate the effect and cost of sampling several answers and voting
- Evaluate when extra test-time compute is worth its latency and cost
- Analyse why a visible reasoning trace is not proof of how an answer was reached

---

## Core explanation

### Reasoning models

A language model produces one token at a time, and each token gets a fixed amount of computation. A hard problem may not be solvable inside one forward pass, but it can be solved over many tokens in which the model writes intermediate steps, tries a route, notices an error and backs up. Asking an ordinary model to "think step by step" (**chain-of-thought prompting**) uses this effect.

A **reasoning model** is trained to do it well. A common recipe is reinforcement learning on tasks whose answers can be checked automatically, such as mathematics with a known result or code with unit tests. The model samples long solutions, correct ones are rewarded, and habits such as checking its own work become more frequent. The DeepSeek-R1 paper reported that reinforcement learning with outcome-based rewards could produce this behaviour, with additional training stages for the final model.

Two consequences follow. Skill improves most where answers are verifiable, and less is promised for tasks like judging the tone of a letter. And you now have a budget decision: many providers expose an **effort** or **thinking budget** setting. In common vendor APIs the reasoning tokens are billed as output tokens even when you are not shown them. Check your provider's documentation.

### Test-time compute trade-offs

**Test-time compute** is any extra computation spent while answering, as opposed to during training. The main forms are:

| Method                  | What it does                              | Needs                    |
| ----------------------- | ----------------------------------------- | ------------------------ |
| Longer reasoning        | More tokens in one chain                  | A reasoning model        |
| Self-consistency        | Sample k chains, take the majority answer | Comparable final answers |
| Best of k with verifier | Sample k, keep one that passes a test     | A trustworthy checker    |
| Search                  | Expand and prune partial solutions        | A scoring function       |
| Cascade or routing      | Cheap model first, escalate if unsure     | An escalation signal     |

**Voting** has simple arithmetic. If each of _k_ chains is independently right with probability _p_, and answers are binary, the majority (odd _k_) is right with probability equal to the sum, for _i_ from (k+1)/2 to _k_, of `C(k,i) * p^i * (1-p)^(k-i)`. With p = 0.7 and k = 5 this is 0.837. With p = 0.4 and k = 5 it falls to 0.317: voting amplifies whatever the model leans towards. Real chains share one set of weights and one prompt, so their errors are **correlated** and the real gain is smaller than the formula says.

**Verification** is stronger than voting. If a test suite decides correctness and each attempt passes independently with probability _p_, at least one of _k_ passes with probability `1-(1-p)^k`. The whole gain depends on the checker. A weak test suite lets a model "succeed" with code that is wrong.

The price is cost and latency. Total latency is roughly time to first token plus output tokens divided by generation speed. A chain of 8,000 reasoning tokens at 80 tokens per second adds 100 seconds. Parallel sampling spends the same money but less waiting. Returns diminish: easy questions gain nothing, and longer chains sometimes talk themselves out of a correct answer.

A **cascade** pays the expensive price only on part of the traffic. If the cheap model costs _c_, the expensive one _e_, and a fraction _r_ is escalated, the average cost is `c + r*e`. It is only as good as the escalation signal: a confidently wrong cheap answer is never escalated.

## Worked example

Suppose input costs _p_ units per 1,000 tokens and output costs 4*p*. A request has 2,000 input tokens. A direct answer uses 300 output tokens. A reasoning answer uses 300 plus 3,000 reasoning tokens. The program computes cost in units of _p_ and voting accuracy.

```python runnable
from math import comb

def cost(inp, out):  # in units of p
    return inp / 1000 * 1 + out / 1000 * 4

direct = cost(2000, 300)
reason = cost(2000, 3300)
print(f"direct={direct:.1f}p reasoning={reason:.1f}p ratio={reason/direct:.2f}")
print(f"cascade with 20% escalation={direct + 0.2 * reason:.2f}p")

def majority(p, k):
    return sum(comb(k, i) * p**i * (1-p)**(k-i) for i in range(k//2 + 1, k + 1))

for p in (0.4, 0.7):
    print(p, [round(majority(p, k), 3) for k in (1, 5, 11)])
print("verifier, p=0.3, k=5:", round(1 - 0.7**5, 3))
```

Output:

```text
direct=3.2p reasoning=15.2p ratio=4.75
cascade with 20% escalation=6.24p
0.4 [0.4, 0.317, 0.247]
0.7 [0.7, 0.837, 0.922]
verifier, p=0.3, k=5: 0.832
```

The cascade costs 6.24p on average, about 41 percent of the 15.2p it would cost to send everything to the reasoning path. Whether that is acceptable depends on how many of the 80 percent that were not escalated are wrong, which only an evaluation on your own questions can tell. The cascade also pays for the cheap call when it escalates.

A decision table for a fictional Chennai fintech might read like this:

| Task                                | Choice                      | Reason                |
| ----------------------------------- | --------------------------- | --------------------- |
| Classify a support ticket           | Small model, no reasoning   | High volume, easy     |
| Reconcile a UPI settlement mismatch | Reasoning plus a code check | Verifiable arithmetic |
| Autocomplete in an app              | Direct answer               | Strict latency        |
| Draft a database migration          | Reasoning, tests, review    | Costly if wrong       |

## Common mistakes

- Turning reasoning on for every request and discovering the bill later.
- Setting a low output limit on a reasoning model, so the budget is spent on thinking and the answer is truncated.
- Applying the voting formula as if samples were independent.
- Treating the displayed reasoning as an audit log of the computation.
- Comparing two models at different effort settings and calling the difference model quality.

## How this is done in industry

Teams measure a **frontier curve** for their own task: accuracy, cost per request and 95th percentile latency at each effort level and model. They pick the cheapest point that meets the accuracy requirement, and re-measure when a model version changes. Long reasoning calls run as background jobs with a progress state, not inside a web request that will time out. Where a checker exists (schema validation, unit tests, a ledger that must balance), it is used before any retry.

**Faithfulness** of the trace needs care. Researchers at Anthropic planted hints in prompts and checked whether the chain of thought admitted using them. The models often used a hint without saying so. A trace is useful for debugging and a partial signal for monitoring, but it cannot rule out an unstated influence. For a regulated decision, record the inputs, the rule or evidence relied on and the check that was run, not only the model's explanation.

A typical failure pattern is the **silent escalation**: a router starts sending most traffic to the expensive path after an input mix changes, and nobody watches the escalation rate. Track _r_ as a metric with an alert.

## Check yourself

1. With p = 0.6 independent and k = 3, what is the majority accuracy?
2. Why can best-of-k with a weak test suite be worse than it looks?
3. A cascade has c = 1 unit, e = 20 units and escalates 15 percent. What is the average cost?

### Answers

1. 3 * 0.36 * 0.4 + 0.216 = 0.648.
2. Selecting for passing tests also selects solutions that exploit gaps in the tests, so the measured pass rate rises while true correctness may not.
3. 1 + 0.15 * 20 = 4 units, because every request pays for the cheap call.

## Do this now

Change the program to find the smallest odd _k_ for which p = 0.7 reaches 0.9. Then write one sentence on why the real system would need more samples than this, or might never reach it. You are done when your _k_ gives at least 0.9 and _k_-2 does not.

## Practise it

Use the "LLM Lab" Sampling Lab to see how temperature changes the spread of answers, which is what voting depends on. The LLM Advanced assignment asks for a cost and quality justification of this kind.

## Further study

- [DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948)
- [Reasoning Models Don't Always Say What They Think](https://arxiv.org/abs/2505.05410)
- Self-Consistency Improves Chain of Thought Reasoning in Language Models (Wang and others).
