---

id: llm-a-09
title: AGI seminar 1: what the term means
minutes: 90
prerequisites:

- How large language models are trained and evaluated

outcomes:

- Compare major definitions of artificial general intelligence
- Analyse the hidden choices inside an AGI claim
- Evaluate a system against a stated definition and say what evidence is missing

---

## Core explanation

### AGI definitions and why they are disputed

**Artificial general intelligence** (AGI) has no agreed definition. That is the first fact to hold on to. A seminar cannot settle it, but it can make you able to ask what a speaker means.

Three families of definition are widely cited.

**Economic.** The OpenAI Charter describes AGI as highly autonomous systems that outperform humans at most economically valuable work. It is concrete about outcomes. It leaves open which work, how "outperform" is measured, whether physical work counts, and whether cost and reliability matter.

**Levels of performance and generality.** Researchers at Google DeepMind (Morris and others, "Levels of AGI") proposed grading systems on how well they perform and how broadly. Their levels run from No AI to Emerging, Competent (at least the 50th percentile of skilled adults), Expert (90th), Exceptional (99th) and Superhuman. They argue for judging capabilities and not mechanisms, requiring both generality and performance, focusing on cognitive and metacognitive tasks, judging potential rather than deployment, using realistic tasks, and treating AGI as a path with stages. Autonomy is discussed separately from capability.

**Learning efficiency.** François Chollet argued that skill at a task is the wrong measure, because skill can be bought with training data and built-in knowledge. Intelligence, in his account, is the efficiency with which a system acquires new skills when facing unfamiliar problems, given what it started with. The ARC family of puzzles was designed in this spirit.

There are other views. Some researchers hold that intelligence requires a body or grounding in the world. Some argue that "general" is the wrong frame because human intelligence is itself a bundle of specialised abilities. Some say the term is mainly marketing and policy language and prefer to talk about specific capabilities and risks.

Why the dispute persists:

| Choice hidden in a definition | Example disagreement                       |
| ----------------------------- | ------------------------------------------ |
| Which humans are the baseline | Median adult or domain expert              |
| Which tasks                   | Cognitive only, or physical too            |
| Performance or learning       | Can do it, or can learn it quickly         |
| Reliability                   | Best run or typical run                    |
| Autonomy                      | With a person guiding or alone             |
| Cost and time                 | Matters or not                             |
| Proof                         | Benchmarks, deployment, or expert judgment |

Different choices give different answers about the same system. Money and law raise the stakes, since a definition may affect contracts, investment or regulation, so definitions are not chosen in a vacuum. Moving the goalposts is claimed by both sides: some say critics redefine intelligence after every success; others say promoters redefine AGI downwards to claim it. Both patterns are possible, which is why you should write the definition down **before** looking at results.

When someone says "AGI by a certain year", that is a forecast about an undefined target unless the speaker also gives a definition and a test. Such forecasts are held with different confidence by company leaders, academic researchers and sceptics. This course states none of them as fact.

## Worked example

A fictional vendor, Nilgiri Labs, says its assistant "is AGI" because it passes law, medicine and programming exams. Score it against three definitions.

| Question        | Economic              | Levels                       | Learning efficiency    |
| --------------- | --------------------- | ---------------------------- | ---------------------- |
| Evidence needed | Output on real jobs   | Percentile across many tasks | Success on novel tasks |
| Exams enough?   | No                    | Partly                       | No                     |
| Missing         | Reliability, autonomy | Breadth, metacognition       | Novelty control        |

Now apply the questions.

1. **Were the exam questions or close copies available in training data?** If unknown, the score may reflect recall.
2. **Can it do a week-long task**, such as a software feature with changing requirements, without a person repairing it? Exams are short and self-contained.
3. **Does it know when it does not know?** Metacognition appears in the Levels framework.
4. **Can it learn a new internal tool from its manual** with a few examples? This probes the learning view.

A fair verdict is: "The evidence shows strong performance on written exams. Under none of the three definitions does that alone establish AGI. We would need results on long tasks, novel tasks and calibration."

A short exchange with illustrative output shows why the typical run matters:

```text
prompt : "Plan the exam timetable for 12 courses with these clashes."
run 1  : valid timetable (illustrative output)
run 2  : two clashes, stated confidently (illustrative output)
```

Reporting only run 1 would answer a different question from "can it do this job". If a task needs 5 correct runs in a row and each run is right with probability 0.9, independently, the chance is 0.9 to the power 5, about 0.59. A system can look excellent in a demonstration and still be unfit to work unattended.

Turn the verdict into a test plan. Pick ten tasks a graduate would do in a first job, such as fixing a reported defect in an unfamiliar repository or reconciling two spreadsheets that disagree. Fix the success condition and the allowed help in writing, run each task five times, and have two people judge the results without knowing which system or person produced them. Report each task separately. An average of 80 percent can hide one task that fails every time, and for a claim about generality that single zero matters more than the mean. The same plan lets you compare against any of the three definitions: the economic one through the choice of tasks, the Levels one through the human baseline, and the learning one by adding a tool the system has never seen.

## Common mistakes

- Treating AGI as a yes or no property that everyone measures the same way.
- Inferring general ability from a few impressive demonstrations.
- Treating fluent language as proof of understanding, or treating any error as proof of no understanding. Humans err too; ask what kind of error and how often.
- Confusing AGI with consciousness. The definitions above are about capability and do not decide questions of experience.
- Repeating a timeline without saying whose it is and what definition it assumes.

## How this is done in industry

In engineering work, teams rarely need the label. They state a capability requirement ("resolve this ticket class with at most 2 percent wrong actions") and test it. When a procurement document or a customer uses "AGI", a good engineer converts it into tasks, thresholds and failure costs. A typical failure pattern is **buying the adjective**: a purchase justified by general claims, followed by disappointment on the specific workflow nobody tested.

In seminars and reviews, a useful practice is the **steelman**: state the opposing position so well that its holders would agree, then test it. An optimist's strongest case points to rapid gains across many unrelated tasks. A sceptic's strongest case points to brittleness on unfamiliar problems and the gap between tests and jobs. Both are claims you can partly examine.

## Check yourself

1. How does Chollet's view differ from the economic one?
2. Name three choices that change whether a system counts as AGI.
3. Why write the definition before testing?

### Answers

1. It measures how efficiently new skills are learned on unfamiliar problems, not how much valuable work the system already does.
2. Any three of: baseline humans, task set, physical tasks, learning or performance, reliability, autonomy, cost, type of proof.
3. Otherwise the definition can drift to fit the result, whichever way the speaker wishes.

## Do this now

Write your own definition in two sentences, then fill the seven rows of the choices table with your choice for each. Swap with a classmate and find one system that passes yours and fails theirs. You succeed if you can name that system or a plausible fictional one.

## Practise it

Use your definition in the discussion part of the LLM Advanced assignment, and use the "Prompt Arena" to observe how results vary between prompts.

## Further study

- [Levels of AGI for Operationalizing Progress on the Path to AGI](https://arxiv.org/abs/2311.02462)
- [On the Measure of Intelligence](https://arxiv.org/abs/1911.01547)
- [OpenAI Charter](https://openai.com/charter/)
