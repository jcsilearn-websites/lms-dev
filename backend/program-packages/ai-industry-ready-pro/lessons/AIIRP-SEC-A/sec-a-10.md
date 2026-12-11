---

id: sec-a-10
title: Governance, risk and compliance
minutes: 90
prerequisites:

- Basic arithmetic and probability

outcomes:

- Compare ISO/IEC 27001, SOC 2 and NIST CSF 2.0 by purpose and output
- Calculate annualised loss expectancy and the value of a control
- Analyse the uncertainty in a risk estimate with ranges and simulation
- Evaluate a risk treatment decision and document who accepts the residual risk

---

## Core explanation

### ISO 27001, SOC 2 and NIST CSF 2.0

**Governance** decides who is accountable and what the organisation wants; **risk management** weighs what can go wrong; **compliance** shows that obligations are met. Three references appear constantly.

**ISO/IEC 27001:2022** specifies requirements for an **information security management system (ISMS)**: scope, leadership, risk assessment and treatment, objectives, internal audit, management review and improvement. Amendment 1:2024 added consideration of climate change to the context clauses. Annex A of the 2022 edition lists 93 controls in four themes: organisational (37), people (8), physical (14) and technological (34). An organisation states which apply, and why not for the rest, in a **Statement of Applicability**. An accredited certification body issues a certificate for a stated **scope**.

**SOC 2** is not a certificate. It is an attestation report by a CPA firm under AICPA criteria on controls at a service organisation, against the **Trust Services Criteria**: security, availability, processing integrity, confidentiality and privacy. A **Type 1** report covers the design of controls at a date; a **Type 2** report also covers whether they operated effectively over a period. Readers must check the scope, period, exceptions and the controls the customer is expected to run. The AICPA has proposed revised criteria dated 2027; check status.

**NIST CSF 2.0** (26 February 2024) is a voluntary framework of outcomes in six Functions: Govern (new in 2.0), Identify, Protect, Detect, Respond, Recover. It uses **Profiles** (current and target) and **Tiers** to describe rigour. There is no CSF certification.

| Item        | ISO/IEC 27001              | SOC 2                           | CSF 2.0                |
| ----------- | -------------------------- | ------------------------------- | ---------------------- |
| Nature      | Management system standard | Attestation report              | Outcome framework      |
| Output      | Certificate                | Report with opinion             | Profile and plan       |
| Typical use | International assurance    | Assuring customers of a service | Organising a programme |

Law is separate: certification does not by itself satisfy duties under the DPDP Act or CERT-In Directions.

### Risk quantification

A **risk** combines how often a loss event happens and how much it costs. A **risk register** records the asset, threat, existing controls, likelihood, impact, owner, treatment and review date. Colour scales are quick but hide that "high" means different things to different people.

The classic quantitative formulas:

- **Single loss expectancy** SLE = asset value × exposure factor (fraction lost).
- **Annual rate of occurrence** ARO = expected events per year.
- **Annualised loss expectancy** ALE = SLE × ARO.
- **Net value of a control** = ALE before − ALE after − annual cost of the control.

These produce one number from uncertain guesses. **FAIR** (Factor Analysis of Information Risk), published by The Open Group as Open FAIR, breaks risk into **loss event frequency** and **loss magnitude**, including secondary losses such as legal and customer effects, and works with **ranges**. A simulation then shows a distribution, so you can say "there is about a one in ten chance of losing more than this in a year", which an average hides. Quantification does not create data; record the source of each estimate and revisit it.

**Treatment** options: reduce (add controls), transfer or share (insurance, contract), avoid (stop the activity) or accept. What remains is **residual risk**, accepted in writing by an owner with authority, with a review date.

### Writing a risk statement

A useful risk statement names the asset, the event and the consequence, so that someone can estimate it: loss of availability of the appointment system for several days because ransomware encrypts its servers. A label such as cyber risk cannot be estimated or treated. For each statement, write the existing controls, the evidence that they work and the owner. When the estimate drives spending, show the inputs next to the result, and show what the decision would be at the low and the high end of each range. If the choice changes within the range, say that better data is needed before spending.

Compliance evidence is collected as work is done, not reconstructed before an audit: access reviews, restore test results, training records and incident notes, each dated and with a named person.

Revisit each statement after an incident, a near miss or a large change to the system, and not only on the yearly date. Note what changed in the estimate and why, so that a reader can follow the history.

## Worked example

Narmada Health (fictional) assesses ransomware on its appointment system. The money unit is p (any currency).

Asset value 800,000 p, exposure factor 0.30, ARO 0.4. A proposal for tested offline backups and endpoint monitoring costs 35,000 p a year and would reduce the exposure factor to 0.10 and ARO to 0.3.

```python runnable
def ale(value, ef, aro):
    return value * ef * aro

before = ale(800_000, 0.30, 0.4)
after = ale(800_000, 0.10, 0.3)
cost = 35_000
print(f"SLE before   {800_000 * 0.30:,.0f}")
print(f"ALE before   {before:,.0f}")
print(f"ALE after    {after:,.0f}")
print(f"net value    {before - after - cost:,.0f}")
```

Output:

```text
SLE before   240,000
ALE before   96,000
ALE after    24,000
net value    37,000
```

The control is worth it **on these estimates**. Now express uncertainty with ranges and a small simulation. Each year has an event with probability drawn from a range, and a loss drawn from a triangular distribution (lowest, highest, most likely).

```python runnable
import random
random.seed(7)
years = 100_000
losses = []
for _ in range(years):
    p = random.uniform(0.2, 0.6)
    losses.append(random.triangular(50_000, 700_000, 200_000)
                  if random.random() < p else 0)
losses.sort()
print(f"mean annual loss  {sum(losses)/years:,.0f}")
print(f"median            {losses[years//2]:,.0f}")
print(f"90th percentile   {losses[int(years*0.9)]:,.0f}")
```

Output:

```text
mean annual loss  127,080
median            0
90th percentile   413,945
```

The median is zero because most years have no event (the probability averages 0.4), while one year in ten costs far more than the mean. A board that hears only the mean will under-prepare. This simple model allows at most one event a year, a stated limitation.

## Common mistakes

- Saying "ISO 27001 certified" without the scope, which may cover one product or office.
- Treating SOC 2 as a certificate, or ignoring exceptions and the period.
- Multiplying ordinal scores (3 × 4) and reading the product as money.
- Presenting a guess with false precision.
- Accepting a risk by silence, with no named owner or review date.

## How this is done in industry

A GRC team maps one set of controls to several frameworks, so one access review serves ISO, SOC 2 and customer questionnaires. Evidence is collected automatically where possible. Control owners are in engineering, not only in the GRC team. Auditors sample evidence over time.

The trade-off is assurance against effort. A common failure pattern is **paper compliance**: policies are written for the audit and nobody follows them, so an incident shows the controls never operated.

## Check yourself

1. What is the difference between SOC 2 Type 1 and Type 2?
2. Compute ALE for SLE 50,000 and ARO 0.2.
3. Why report a percentile as well as a mean?

### Answers

1. Type 1 covers design at a date; Type 2 also covers operation over a period.
2. 10,000 per year.
3. The mean hides rare large losses that matter for capital and insurance decisions.

## Do this now

In the first script, change the ARO after the control to 0.15 and recompute the net value. It worked if you get an ALE after of 12,000 and a net value of 49,000, up from 37,000.

## Practise it

Produce a risk register and treatment note in the Cyber Security Advanced assignment.

## Further study

- ISO/IEC 27001:2022 and Amendment 1:2024, from [iso.org](https://www.iso.org/standard/27001)
- NIST CSF 2.0: [nist.gov](https://www.nist.gov/news-events/news/2024/02/nist-releases-version-20-landmark-cybersecurity-framework)
- The Open Group, Open FAIR Risk Taxonomy: [pubs.opengroup.org](https://pubs.opengroup.org/security/o-rt)
- AICPA Trust Services Criteria.
