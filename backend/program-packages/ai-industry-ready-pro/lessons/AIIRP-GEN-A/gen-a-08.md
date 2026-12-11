---

id: gen-a-08
title: GenAI product thinking and ROI
minutes: 90
prerequisites:

- Productising generative AI
- Basic arithmetic with percentages

outcomes:

- Evaluate candidate use cases by value, feasibility, error tolerance and data readiness
- Calculate net benefit, return on investment and payback with review and error costs
- Design an experiment that measures impact against a baseline
- Compare build, buy and do-nothing options with a stated sensitivity analysis

---

## Core explanation

Many AI projects fail because they solve a problem nobody measured. Product thinking starts from a **job** a person does, its current cost and quality, and asks whether a model changes that enough to pay for itself and its risks.

### Choosing use cases

Score candidates on a few questions.

- **Value**: how often is the task done, how long does it take, what is a mistake worth?
- **Feasibility**: is the needed information available to the system, in a usable form?
- **Error tolerance**: what happens when it is wrong? A draft that a person edits tolerates errors. An automatic decision about a loan does not.
- **Verifiability**: can a person check the result much faster than doing it? If checking costs as much as doing, there is no saving.
- **Data and legal readiness**: permission to use the data, personal data handling under the DPDP Act and sector rules, and ownership of outputs.
- **Alternative**: would a form, a search box, a rule or a normal classifier do the job? Choose the simplest thing that works.

A useful pattern is a **ladder of autonomy**: suggest, draft for approval, act with an easy undo, act alone. Start low and move up only when measured error rates justify it.

Write the success metric and the **guardrail metrics** before building. For a support drafting tool: success is average handling time; guardrails are reopened tickets, customer satisfaction and the share of drafts with wrong facts. A faster team that sends wrong answers is not a success.

### Measuring return on investment

**Return on investment** (ROI) is (benefit minus cost) divided by cost, over a stated period. The honest version counts what is often left out:

| Cost item | Often forgotten                     |
| --------- | ----------------------------------- |
| Build     | Evaluation sets, security review    |
| Run       | Model tokens, retrieval, monitoring |
| Human     | Review time, rework, training users |
| Risk      | Cost of errors that slip through    |
| Change    | Maintenance, model migrations       |

**Benefit** should be time **actually reallocated** or extra throughput actually sold, not minutes that evaporate. Multiply by an **adoption rate**: a tool used by 40 % of agents delivers 40 % of the theoretical saving. **Payback period** is the one-time cost divided by monthly net benefit.

To claim impact you need a comparison. Prefer a **randomised A/B** test: assign tickets or users at random, measure both groups over the same period, and report the difference with an interval. If randomising is not possible, use a **staggered rollout** or a before-and-after comparison, and say that season, staff changes and a motivated pilot group can explain part of the effect. Measure quality blind, with reviewers who do not know which group produced an answer. Watch **novelty effects** and **gaming**: if handling time is the only target, people close tickets early.

Because estimates are uncertain, run a **sensitivity analysis**: change one assumption at a time and see which flips the decision. A decision that survives pessimistic values is robust; one that depends on adoption being above 80 % is a bet.

**Build, buy or do nothing.** Buying a product is fast and shifts maintenance to a vendor, but check data location, retention, training use, exit and price changes. Building gives control and requires a team that keeps evaluating forever. Doing nothing is a real option with a cost and a benefit of zero, and it is the baseline the others must beat.

## Worked example

A fictional insurer, "Kaveri Mutual", considers a drafting assistant for 30 claim agents. Each handles 25 emails per day for 22 days a month. Today an email takes 6 minutes. With a draft, assume 3.5 minutes including review. Made-up costs: agent time 5 units per minute, 0.8 units of model cost per email, 40,000 units of monthly platform and monitoring, a one-time build of 900,000 units. A wrong detail slips through in 0.5 % of assisted emails and costs 300 units to repair (extra errors compared with today).

```python runnable
def model(adoption=0.7, minutes_saved=2.5, error_rate=0.005):
    emails = 30 * 25 * 22 * adoption
    gross = emails * minutes_saved * 5
    run = emails * 0.8 + 40000 + emails * error_rate * 300
    return gross, run, gross - run

gross, run, net = model()
build = 900000
print(f"gross={gross:,.0f} run={run:,.0f} net={net:,.0f} per month")
print(f"payback={build / net:.1f} months")
print(f"year-1 ROI={(12 * net - build) / (build + 12 * run):.0%}")

for name, kw in [("adoption 30%", {"adoption": 0.3}), ("saves 1 min", {"minutes_saved": 1.0}),
                 ("errors 3%", {"error_rate": 0.03})]:
    print(f"{name:13s} net={model(**kw)[2]:>10,.0f}")
```

```text
gross=144,375 run=66,565 net=77,810 per month
payback=11.6 months
year-1 ROI=2%
adoption 30%  net=    10,490
saves 1 min   net=    -8,815
errors 3%     net=    -8,815
```

The base case pays back within a year. The sensitivity table says what to verify first: how many minutes are really saved matters a great deal, and adoption and error rate each cut the net sharply. A four-week pilot should therefore measure **minutes saved** and **error rate** on real emails, not collect opinions.

Note the ROI definition: year-one cost includes build and twelve months of running cost, and the benefit is twelve months of gross value. Another team might report ROI on build only and get a larger figure; always state the formula.

The experiment: randomly assign incoming emails to drafted or undrafted within each agent, for four weeks. Primary metric: minutes per email. Guardrails: reopen rate and blind quality score on a random sample of 200 per arm. Decide thresholds before looking, for example continue only if time falls at least 25 % and reopen rate does not rise by more than one percentage point.

## Common mistakes

- Starting from the model ("where can we use an LLM") instead of a measured problem.
- Counting every saved minute as saved money.
- Ignoring review time, rework and error costs.
- Judging a pilot with enthusiasts and no control group.
- Changing the success metric after seeing results.
- Treating the model price as the whole running cost.

## How this is done in industry

A product manager writes a short document: user and job, current baseline, proposed ladder step, metrics and guardrails, risks, data permissions, cost estimate with assumptions and a kill criterion. Engineers add the evaluation plan; legal and security review data use. Reviews happen at fixed gates: prototype, offline evaluation, limited pilot, wider release.

A common failure pattern: a demo impresses leadership, the pilot is run by volunteers who edit drafts patiently, the reported saving is large, and the full rollout shows little change because most people do not use the tool or recheck every sentence. Randomised assignment, usage logs and a plan for adoption would have exposed this early.

Killing a project that does not meet its stated threshold is a normal result, not a failure of the team.

## Check yourself

1. Why does verifiability matter when choosing a use case?
2. Gross benefit 200,000 and running cost 60,000 a month, build 700,000. What is the payback in months?
3. Name two guardrail metrics for an assistant that drafts replies.
4. Why is a before-and-after comparison weaker than a randomised test?

### Answers

1. If checking the output takes as long as doing the task, no time is saved even if outputs are good.
2. Net is 140,000, so 700,000/140,000 = 5 months.
3. Reopen rate and factual error rate in sampled drafts (also customer satisfaction).
4. Other changes in the same period can explain the difference, while randomisation balances them between groups.

## Do this now

Add a `break_even_minutes` calculation to the code: the minutes saved per email at which monthly net is zero, at 70 % adoption. You know it works when putting that value back into `model` gives a net within a few units of zero.

## Practise it

Write a one-page business case with a sensitivity table for a use case from your college, using the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- NIST AI Risk Management Framework and its Generative AI Profile, AI 600-1 [PDF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
- Digital Personal Data Protection Rules, 2025 (official gazette text)
