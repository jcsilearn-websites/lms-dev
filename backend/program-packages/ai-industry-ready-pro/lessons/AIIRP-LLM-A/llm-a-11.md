---

id: llm-a-11
title: AGI seminar 3: safety, work and the engineer
minutes: 90
prerequisites:

- AGI seminar 1 and 2

outcomes:

- Compare the main positions in the debate on AI safety, alignment and governance
- Analyse a labour claim by separating tasks, jobs and exposure
- Evaluate a forecast using explicit questions
- Design a personal plan for engineering skill and responsibility

---

## Core explanation

### The safety, alignment and governance debate

**Safety** means the system does not cause harm; **alignment** means it pursues what its principals (the people it acts for) intend, including unstated limits; **governance** means who decides and who is accountable.

An everyday form of misalignment is **specification gaming**: an optimiser meets the stated measure and misses the intent, like a coding agent that edits the test to make it pass. This is observed behaviour, which is why graders and tests should sit outside what the agent can edit. Claims about much more capable future systems are extrapolation, and people disagree about how far to carry them.

Positions, stated as fairly as possible:

| Position            | Core claim                                                | Held by                            |
| ------------------- | --------------------------------------------------------- | ---------------------------------- |
| Severe-risk         | Capable systems could escape control; act early           | Some researchers and lab leaders   |
| Present-harms       | Bias, fraud, surveillance and concentration matter now    | Many ethics and social researchers |
| Sceptical           | Current methods will not reach the feared capability soon | Some researchers                   |
| Openness            | Open models spread benefits and allow scrutiny            | Many open-source developers        |
| Caution on openness | Released weights cannot be recalled                       | Some safety and policy groups      |

These are not exclusive; one person can care about present fraud and future control. The International AI Safety Report, chaired by Yoshua Bengio, whose second edition appeared in 2026, groups risks into malicious use, malfunctions and systemic risks, and reports that risk management is improving but remains insufficient. Research areas include evaluations for dangerous capabilities, interpretability, oversight of agents and access control. Governance tools range from laws such as the EU AI Act, to guidelines such as India's, to company policies and technical standards.

### Labour-market effects and what an engineer should do

A **job** is a bundle of **tasks**. **Exposure** means a task could be affected by AI; it does not mean the job will disappear, since adoption depends on cost, accuracy needs, law, trust and reorganisation. An ILO and NASK index published in May 2025 estimated that about one in four jobs worldwide has some exposure to generative AI, with clerical work most exposed, and concluded that transformation is more likely than outright replacement. This is an exposure estimate, not a measured loss.

Competing claims: that productivity gains will create new work, as earlier technologies did; that this time entry-level tasks vanish faster than new ones appear, which would squeeze juniors; and that effects will be slow because organisations change slowly. Evidence is still arriving, and averages can hide groups who lose.

What an engineer can do: learn fundamentals deeply enough to **check** generated work; own a domain (payments, health, manufacturing) so you can say what correct means; build evaluation and testing skill; be honest about what a system cannot do; refuse to ship what you would not accept being used on yourself; and know the reporting channel.

**Six questions to examine any claim**: What exactly is claimed, with which definition? Who says it and what do they gain? What evidence exists, and what would count against it? Is it a measurement, an extrapolation or a value judgment? Over what time? Who bears the cost if it is wrong?

## Worked example

Take the claim "AI will remove junior programming jobs within two years" from a fictional webinar speaker who sells an AI coding product.

| Question                 | Answer                                            |
| ------------------------ | ------------------------------------------------- |
| Definition               | "Remove" and "junior" are not defined             |
| Interest                 | Sells the tool                                    |
| Type                     | Forecast                                          |
| Evidence offered         | A demonstration of a small web app                |
| Counter-evidence to seek | Hiring data by role and year; task studies        |
| Not addressed            | Maintenance, review, requirements, accountability |

Rewrite it so it can be tested: "In our company, the share of hires with under one year of experience in software roles will fall by half between 2026 and 2028." Now it has a measure, a population and a date. It can be wrong.

A task view of a fictional trainee engineer in Coimbatore:

| Task                    | Share of week | Exposure (our judgment) | Human check                  |
| ----------------------- | ------------- | ----------------------- | ---------------------------- |
| Boilerplate code        | 25%           | High                    | Review                       |
| Debugging production    | 20%           | Medium                  | Evidence from logs           |
| Clarifying requirements | 20%           | Low                     | Conversation                 |
| Tests                   | 15%           | Medium                  | Do they test the right thing |
| Documentation, meetings | 20%           | Mixed                   | Accuracy                     |

Illustrative arithmetic: if tools halve the time of the 25 percent high-exposure task, 12.5 percent of the week is freed. That is not 12.5 percent fewer engineers: more work may be requested, and review time may grow. If review of the generated code adds 5 percent of the week, the net gain is 7.5 percent.

A personal plan makes the advice concrete: this semester, one domain to read about; one habit (write the test before asking a tool for code); one measure (can you explain every line you submit in a viva).

Apply the same care to a safety claim. "Our assistant is safe because it refuses harmful requests" names no harm, no test and no failure rate. A testable version is: "In 500 authorised attempts on a test system holding fake records, no attempt revealed a canary record, and every write action required approval." It is still limited, since zero in 500 leaves an upper bound near 0.6 percent and covers only the attacks that were tried. Saying what was not tested is part of the claim, and is a habit an engineer can practise from the first project.

## Common mistakes

- Presenting a forecast as a fact, or dismissing all forecasts.
- Treating "exposed" as "replaced".
- Arguing as if only one risk, present or future, can matter.
- Caricaturing the other side.
- Waiting for certainty before taking any precaution, or accepting any restriction without asking what it prevents.

## How this is done in industry

Organisations that deploy AI keep a named owner per system, a risk review, evaluation gates, human oversight for consequential decisions, an incident channel and a way to switch features off. Some run staff retraining alongside automation; some only cut cost. As an engineer you can influence the design: who can override a decision, whether people can contest it, what is logged. A typical failure pattern is **automation complacency**: reviewers approve model output because it is usually right, so the review no longer catches the rare serious error. Measure review quality, for example by seeding known errors in a test environment.

## Check yourself

1. What is specification gaming? Give an example from coding.
2. Why is exposure different from job loss?
3. Which questions would you ask first about "AI will solve cancer in five years"?

### Answers

1. Meeting the literal measure while missing the intent, such as hard-coding expected outputs so tests pass.
2. Tasks may change without the job ending, and adoption depends on cost, reliability, law and organisation.
3. Which cancers and what does "solve" mean; who says it and why; what evidence of clinical outcomes would support or refute it; and how trials and approval fit into the time.

## Do this now

Take one claim you saw this month about AI and answer the six questions. You are done when the claim is rewritten so that a future observation could show it wrong.

## Practise it

Close the LLM Advanced assignment with a short reflection on safety controls and your own responsibility. The secure code review in the "Security Lab" is practice in checking work you did not write.

## Further study

- [Generative AI and Jobs: A Refined Global Index of Occupational Exposure (ILO Working Paper 140)](https://www.ilo.org/sites/default/files/2025-05/WP140_web.pdf)
- [International AI Safety Report 2026](https://arxiv.org/abs/2602.21012)
- India AI Governance Guidelines (MeitY, November 2025).
