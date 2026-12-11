---

id: sec-a-11
title: Security careers and certification mapping
minutes: 90
prerequisites:

- The earlier lessons of this course

outcomes:

- Compare security roles by their daily work, skills and evidence of competence
- Analyse a job description and map its requirements to skills and certifications
- Design a twelve month development plan with verifiable evidence
- Evaluate certification claims against official outlines and your own goals

---

## Core explanation

### Career paths and certifications

Security is a set of different jobs. Most entry roles build on ordinary computing skill: networking, Linux and Windows, scripting, and reading logs.

| Role                          | Daily work                       | Evidence you can show           |
| ----------------------------- | -------------------------------- | ------------------------------- |
| SOC analyst                   | Triage alerts, escalate          | Log analysis write-ups          |
| Incident responder            | Contain and investigate          | Timelines, playbooks            |
| Detection engineer            | Write and test rules             | Rules with test events          |
| Application security engineer | Review code and designs          | Threat models, fixes            |
| Cloud security engineer       | Guardrails, IAM                  | Infrastructure policy code      |
| Penetration tester            | Authorised testing and reporting | Clear lab reports               |
| GRC analyst                   | Risk, audit, policy              | Risk register, control mapping  |
| Security architect            | Design choices and trade-offs    | Design documents (later career) |

AI security work now appears inside several of these: threat-modelling agents, testing LLM features and protecting model and data pipelines.

A **certification** is evidence that you passed an exam against a published outline. It helps screening and gives structure; it does not replace skill. Facts below are as of December 2026; always confirm on the issuer's page before paying.

| Certification                   | Issuer                    | Notes                                                                                        |
| ------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------- |
| Certified in Cybersecurity (CC) | ISC2                      | Entry level; new outline effective 1 September 2026                                          |
| Security+                       | CompTIA                   | Foundation breadth; V7 (SY0-701) English exam retires 11 June 2027, V8 is the newer version  |
| CySA+                           | CompTIA                   | Analyst focus; V4 (CS0-004) launched 23 June 2026                                            |
| CKS                             | CNCF and Linux Foundation | Practical Kubernetes security; requires having passed CKA earlier                            |
| OSCP and OSCP+                  | OffSec                    | Practical penetration testing; the OSCP+ designation lasts three years, OSCP does not expire |
| CISSP                           | ISC2                      | Experienced professionals; five years of experience required; new outline from 15 April 2027 |

Cloud providers also offer security specialty certifications, and ISO 27001 auditor or implementer courses suit GRC work. Cost and renewal rules (continuing education credits, maintenance fees) differ, so budget for keeping a certification, not only for earning it. Students usually cannot hold CISSP: without the experience, a pass leads to the Associate status.

### Evidence beats claims

A recruiter can check what you did. Useful evidence: a repository with your own detection rules and tests, a clean incident report on lab data, a threat model of your college project, a capture-the-flag write-up that explains **the fix**, and responsible reports through a published vulnerability disclosure programme **within its stated scope**. Testing any system without written authorisation is not experience; it is an offence and it ends careers.

### Mapping a job description

Read the verbs. "Monitor, triage, escalate" means SOC; "automate, build pipelines" means engineering; "assess, audit, report to management" means GRC. Split requirements into **must have**, **can learn** and **wish list**. Map each must-have to an artefact you can show. Frameworks such as the NICE Workforce Framework (NIST SP 800-181) give common names for work roles, knowledge and skills.

### Interviews and honest claims

In an interview, expect to explain one piece of your evidence in detail: why you chose the method, what you could not determine and what you would do next with more time. Practise saying "I do not know, and this is how I would find out", which is a better answer than a confident guess in a role where wrong conclusions have costs. List only skills you can demonstrate, and mark the others as learning.

Look after the conditions around the work as well. Operations roles may involve shifts and on-call duty, consulting roles involve travel and writing, and governance roles involve long conversations with people who do not want another control. Ask people who do the job what a normal week looks like before you commit a year of study to it.

Keep a simple log of what you practised and what you could not do. After a few months it shows your progress, gives you material for interviews and tells you which gap to close next, which is more reliable than memory.

Revisit the plan every quarter and change it when the evidence says so.

## Worked example

A fictional posting, "Junior Security Analyst, Tapti Payments": _monitor SIEM alerts; investigate phishing; write basic detection rules; familiarity with AWS IAM; Security+ preferred; good written English._

Mapping:

| Requirement          | Your evidence             | Gap                                                      |
| -------------------- | ------------------------- | -------------------------------------------------------- |
| Monitor SIEM alerts  | Security Lab SOC analysis | Practise more datasets                                   |
| Investigate phishing | None                      | Write a playbook and analyse headers of training samples |
| Detection rules      | Two Sigma-style rules     | Add test events                                          |
| AWS IAM              | Course only               | Build a free tier least-privilege exercise               |
| Security+            | None                      | Decide using the outline                                 |
| Writing              | Project report            | Practise one-page incident summaries                     |

Scoring the gap helps order work. Weight each requirement and rate your evidence from 0 to 1.

```python runnable
reqs = [("SIEM alerts", 3, 0.6), ("phishing", 3, 0.0), ("detection rules", 2, 0.7),
        ("AWS IAM", 2, 0.3), ("Security+", 1, 0.0), ("writing", 2, 0.8)]
score = sum(w * e for _, w, e in reqs) / sum(w for _, w, _ in reqs)
print(f"match: {score:.0%}")
for name, w, e in sorted(reqs, key=lambda r: -r[1] * (1 - r[2]))[:3]:
    print(f"gap {w * (1 - e):.1f}  {name}")
```

Output:

```text
match: 42%
gap 3.0  phishing
gap 1.4  AWS IAM
gap 1.2  SIEM alerts
```

The number is only a planning aid, built from your own weights. Phishing comes first: it is important and you have nothing to show.

A twelve month plan for a third-year student might be: months 1 to 3, networking, Linux and log analysis, with two written investigations; months 4 to 6, an entry certification if it fits the budget, plus detection rules in a repository; months 7 to 9, a cloud or application security project with a threat model; months 10 to 12, an internship application set with evidence linked, and a mock interview where you explain one incident aloud.

## Common mistakes

- Collecting certificates with nothing built.
- Paying for a course on a retiring exam version without checking dates.
- Listing tools in a resume that you cannot explain in a viva or interview.
- Describing unauthorised testing as experience.
- Ignoring communication; analysts spend much of their time writing.

## How this is done in industry

Hiring teams screen for basics, then give a practical exercise: read this log, explain this alert, find the flaw in this snippet. Early careers often start in a SOC or in IT operations and move sideways into engineering. Employers may sponsor certifications after joining.

The trade-off is breadth against depth: a broad base makes you useful early, and one deep area makes you memorable. A common failure pattern is **certificate-only preparation**: a candidate who can define terms but cannot say what they would do at 2 a.m. with a suspicious sign-in.

## Check yourself

1. Why can a certification not replace evidence?
2. What must you check before booking an exam?
3. How would you turn a lab exercise into portfolio evidence?

### Answers

1. It shows exam knowledge, while employers also need proof that you can apply it and explain choices.
2. The current outline, exam version and retirement dates, prerequisites, cost and renewal rules on the issuer's site.
3. Write a short report: question, data, method, findings, fix and limitations, with no real personal data.

## Do this now

Take one real job posting and make the three-column table above. It worked if every must-have has an artefact or a dated action.

## Practise it

Use the Security Lab (offline CTF) to produce a write-up, and attach your development plan to the Cyber Security Advanced assignment.

## Further study

- ISC2 certification outlines: [isc2.org](https://www.isc2.org/certifications/cissp/cissp-certification-exam-outline)
- CompTIA CySA+: [comptia.org](https://www.comptia.org/en/certifications/cybersecurity-analyst/v4/)
- Linux Foundation, CKS: [training.linuxfoundation.org](https://training.linuxfoundation.org/certification/certified-kubernetes-security-specialist/)
- NIST SP 800-181, NICE Workforce Framework.
