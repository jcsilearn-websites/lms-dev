---

id: llm-a-07
title: Governance and compliance for AI
minutes: 90
prerequisites:

- What personal data is, at a basic level
- Fractions and percentages

outcomes:

- Apply the main duties of India's DPDP Act 2023 to an LLM feature
- Classify an AI use case under the EU AI Act's risk approach and timeline
- Calculate and compare group fairness metrics and document them in a model card
- Evaluate copyright and acceptable-use risks in an enterprise AI policy

---

## Core explanation

> **Note:** This lesson is engineering literacy, not legal advice. Dates are as of December 2026. A real project needs a lawyer.

### India's DPDP Act 2023

The **Digital Personal Data Protection Act, 2023** covers digital personal data. The person the data is about is the **Data Principal**; whoever decides why and how it is processed is the **Data Fiduciary**; one who processes on its behalf is a **Data Processor**. Processing needs **consent** (free, specific, informed, after a notice, and withdrawable) or one of the listed **legitimate uses**, such as a medical emergency or certain employment purposes. A **child** is anyone under 18, and processing a child's data generally needs verifiable consent of a parent or guardian, with some exemptions.

The **DPDP Rules, 2025** were notified in November 2025 (the Press Information Bureau gives 14 November) with an eighteen-month phased timeline, so the main duties on fiduciaries are expected to apply from around May 2027. Duties include a clear separate notice, reasonable security safeguards, telling affected people and the Data Protection Board about breaches, and publishing how Data Principals can use their rights, with grievances answered within a published period of not more than 90 days. **Significant Data Fiduciaries** have extra duties such as independent audits and impact assessments. Penalties reach 250 crore rupees for failing to keep reasonable security safeguards and 200 crore for failures on breach notification or children's obligations.

For an LLM feature, translate this into engineering: know which prompts, logs, embeddings and fine-tuning sets contain personal data; collect only what the purpose needs; set retention; make erasure reach the vector index and the logs; and have a contract with the model provider covering where data goes and whether it is used for training. Removing data from trained weights is hard, which is a strong reason not to train on personal data casually.

### The EU AI Act

Regulation (EU) 2024/1689 can apply to a provider outside the EU whose system or output is used there. It is **risk based**: prohibited practices (such as social scoring), **high-risk** systems with heavy duties (risk management, data quality, documentation, logging, human oversight), **transparency** duties (tell people they are talking to AI, mark synthetic content) and minimal risk with no specific duties. Separate duties apply to providers of **general-purpose AI models**.

| Applies from    | What                                         |
| --------------- | -------------------------------------------- |
| 2 February 2025 | Prohibitions and AI literacy                 |
| 2 August 2025   | General-purpose model duties, governance     |
| 2 August 2026   | General application, transparency duties     |
| 2 December 2027 | High-risk uses listed in Annex III           |
| 2 August 2028   | High-risk AI in regulated products (Annex I) |

The last two dates were postponed by the **Digital Omnibus on AI**, Regulation (EU) 2026/1744, in force since July 2026, which also gave some existing systems a short extra period for marking synthetic content. Annex III includes education and employment, so a system that scores exam answers or ranks job applicants is likely high-risk. Fines for prohibited practices reach 35 million euros or 7 percent of worldwide annual turnover, whichever is higher for a company.

India has no single AI law as of this date. MeitY's India AI Governance Guidelines (November 2025) are principle-based and rely on existing laws.

### Model cards, bias and fairness

A **model card** states what a model is for and not for, the data used, evaluation results including per-group results, known limits and an owner. It is useful only if updated with each release.

**Bias** can enter through data, labels, the chosen target or deployment. Three common group metrics:

- **Demographic parity**: equal selection rates across groups.
- **Equal opportunity**: equal true positive rates (qualified people are selected equally often).
- **Predictive parity**: equal precision (a selected person is equally likely to be qualified).

When groups have different base rates, criteria such as these generally cannot all hold together, apart from trivial or perfect classifiers. Choosing a metric is a decision about which error matters, made with the affected people in mind. Dropping the protected column does not remove bias, because other columns can stand in for it.

### Copyright and enterprise AI policy

Open questions include whether training on copyrighted work is permitted, who owns model output, and when output copies protected text. The answers differ by country and are being litigated. In India a government committee working paper of December 2025 proposed a mandatory blanket licence with payment for training on lawfully accessed works; it is a proposal, not law. The EU Act requires general-purpose model providers to have a copyright compliance policy and to publish a training data summary.

An **enterprise AI policy** says which tools are approved; which data classes may be entered; that a person is accountable for output; how code licences are checked; when to disclose AI use; who approves new use cases; and how to report an incident. A ban without an approved alternative pushes people to unapproved tools (**shadow AI**).

## Worked example

A fictional company screens 1,000 internship applications. Group A: 600 applicants, 300 qualified, 240 selected of whom 210 qualified. Group B: 400 applicants, 100 qualified, 100 selected of whom 60 qualified.

```python runnable
groups = {"A": (600, 300, 240, 210), "B": (400, 100, 100, 60)}
for name, (total, qualified, selected, correct) in groups.items():
    print(name,
          f"selection={selected/total:.2f}",
          f"true_positive={correct/qualified:.2f}",
          f"precision={correct/selected:.3f}")
print(f"selection ratio B/A = {(100/400)/(240/600):.3f}")
```

Output:

```text
A selection=0.40 true_positive=0.70 precision=0.875
B selection=0.25 true_positive=0.60 precision=0.600
selection ratio B/A = 0.625
```

Qualified people in group B are selected less often (0.60 against 0.70), the selection rate ratio is 0.625, and a selected B applicant is less likely to be qualified. A model card should report all three, state the metric chosen and why, and name who reviews it. This is a hiring use, so under the EU Act it would likely be high-risk if used for EU applicants, and under DPDP the applicants are Data Principals.

A short classification list for practice:

| Use case                                      | Likely EU treatment |
| --------------------------------------------- | ------------------- |
| Scoring citizens for general social behaviour | Prohibited          |
| Ranking job applicants                        | High risk           |
| Customer chatbot                              | Transparency duty   |
| Spam filter                                   | Minimal             |

## Common mistakes

- Saying the DPDP duties are all in force today, or that nothing applies yet. Check the phase.
- Thinking an Indian company is outside the EU Act although its product is sold in the EU.
- Claiming "our model has no bias because we removed gender".
- Pasting customer data or secret code into a consumer chatbot.
- Treating AI output as free of licence and copyright risk.

## How this is done in industry

Teams keep a **use case register** with owner, data classes, risk class and status. A light review precedes low-risk uses and a fuller assessment precedes high-risk ones. Engineers supply the evidence: data lineage, evaluation by group, logs, and the human oversight design. A typical failure pattern is **paper compliance**: a policy and model card exist, but nobody measures the metric after release and the card describes a model that was replaced months ago. Tie the card to the release pipeline.

## Check yourself

1. A chatbot for class 9 students stores chats. Which DPDP issue is central?
2. Why can dropping the gender column fail to remove gender bias?
3. When do the EU Annex III high-risk duties apply?

### Answers

1. The users are children, so verifiable parental or guardian consent and the child protections matter, subject to any exemption in the rules, along with minimisation and retention.
2. Other features, such as names, colleges or career gaps, can be correlated with gender and carry the signal.
3. From 2 December 2027, after the Digital Omnibus postponed them.

## Do this now

Change group B so that 120 are selected, of whom 70 are qualified. Rerun and write which metrics improved and which got worse. You are done when you can state the trade-off in one sentence.

## Practise it

Write a one-page model card and data inventory in the LLM Advanced assignment.

## Further study

- Digital Personal Data Protection Act, 2023 and DPDP Rules, 2025 (MeitY).
- [European Commission: AI Act overview](https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai)
- [PIB backgrounder on the DPDP Rules, 2025](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)
- Model Cards for Model Reporting (Mitchell and others).
