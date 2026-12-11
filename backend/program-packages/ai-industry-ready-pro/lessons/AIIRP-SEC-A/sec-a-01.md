---

id: sec-a-01
title: Red, blue and purple teaming
minutes: 90
prerequisites:

- Networking and operating system basics
- The Practitioner level of Cyber Security and Ethical Hacking or equivalent

outcomes:

- Compare the goals, rules and evidence of red, blue and purple team work
- Design an adversary emulation plan that is scoped, authorised and measurable
- Analyse detection coverage from the results of a purple team exercise
- Evaluate whether a testing activity is permitted by its rules of engagement

---

## Core explanation

### Red, blue and purple teams

A **red team** simulates an adversary who has a goal, for example "read records from the payroll database", and tries to reach it without telling most defenders. It measures whether the organisation as a whole prevents, notices and handles a realistic intrusion. A **blue team** runs the defences: monitoring, triage, incident response, hardening. **Purple teaming** is not a third permanent team. It is a way of working in which both sides sit together, run one behaviour at a time, and check immediately what the defences saw.

These activities differ from two others that students often confuse with them.

| Activity             | Question it answers                           | Typical output            |
| -------------------- | --------------------------------------------- | ------------------------- |
| Vulnerability scan   | Which known weaknesses exist                  | List of findings          |
| Penetration test     | Can the weaknesses in this scope be exploited | Proven findings, fixes    |
| Red team exercise    | Can a goal be reached unnoticed               | Attack narrative, gaps    |
| Purple team exercise | Which behaviours do we detect                 | Coverage table, new rules |

A red team report that says only "we reached the database" is weak. A useful one gives a timeline, the control that should have stopped or detected each step, and what the logs showed.

### Rules of engagement

Every offensive activity needs **written authorisation** from someone with the authority to give it, before it starts. The rules of engagement record the scope (systems and accounts in and out), the time window, allowed and forbidden actions, the handling of any personal data encountered, emergency contacts, a stop condition, and who knows about the exercise (often called the white team or control group). A system owned by a third party, such as a cloud service or a payment gateway, is out of scope unless that party's terms allow the test. Without this document the same keystrokes can be an offence under the Information Technology Act, 2000.

### Adversary emulation concepts

**Adversary emulation** means reproducing the behaviour of a particular kind of threat actor, drawn from threat intelligence, instead of trying everything. **MITRE ATT&CK** is the common vocabulary: _tactics_ are the reasons for an action (initial access, persistence, lateral movement, exfiltration), _techniques_ are how it is done, each with an identifier such as `T1078` (Valid Accounts). The Center for Threat-Informed Defense publishes emulation plans, including small "micro emulation" plans that exercise one compound behaviour.

An emulation plan is built in this order.

1. State the business objective and the crown-jewel asset.
2. Choose a threat profile that plausibly targets that asset and say why.
3. List a short chain of behaviours as ATT&CK technique identifiers.
4. For each behaviour, write the expected telemetry: which log, which field.
5. Define safe stand-ins. A synthetic file named `payroll-test.csv` replaces real data; a harmless marker process replaces anything that could damage a system.
6. Set success and stop criteria, and a cleanup list.

Step 4 is what makes the exercise useful. If you cannot say which log should show a behaviour, you have found a visibility gap before running anything.

> **Key idea:** Emulation tests behaviours, which are costly for an adversary to change, more than it tests particular files or addresses, which are cheap to change.

### Measuring a purple team exercise

For every behaviour record one of four results: **prevented**, **alerted**, **logged only** (the data exists but nothing fired), or **not visible**. The order matters: "logged only" is fixed by writing a detection, while "not visible" needs a new log source first. Also record time to detect, and whether the alert gave an analyst enough context to act.

## Worked example

Sahyadri Cloud Retail (a fictional company) wants to test its order database. The lab exercise runs five behaviours against a copy of the environment.

```python runnable
results = [
    ("T1078 valid account sign-in from new country", "alerted", 4),
    ("T1087 account discovery", "logged", None),
    ("T1021 remote service to second host", "logged", None),
    ("T1005 collect synthetic file", "invisible", None),
    ("T1567 upload to external storage", "prevented", 0),
]
total = len(results)
covered = [r for r in results if r[1] in ("prevented", "alerted")]
data_only = [r[0] for r in results if r[1] == "logged"]
blind = [r[0] for r in results if r[1] == "invisible"]
print(f"prevented or alerted: {len(covered)}/{total} = {100*len(covered)/total:.0f}%")
print(f"telemetry present:    {total-len(blind)}/{total} = {100*(total-len(blind))/total:.0f}%")
print("write detections for:", [d.split()[0] for d in data_only])
print("add log sources for: ", [b.split()[0] for b in blind])
```

Output:

```text
prevented or alerted: 2/5 = 40%
telemetry present:    4/5 = 80%
write detections for: ['T1087', 'T1021']
add log sources for:  ['T1005']
```

Read the two percentages together. Telemetry is present for 80 % of behaviours but only 40 % lead to any action, so most of the next sprint is detection writing. One behaviour (reading the file) needs file access auditing on that host before any rule is possible. The figure is coverage of _these five behaviours only_; it is not "the organisation is 40 % secure".

## Common mistakes

- Treating a red team as a longer penetration test. The goal and the secrecy differ.
- Testing before written authorisation, or assuming a manager's verbal yes covers a cloud provider or a vendor.
- Colouring a technique green on an ATT&CK heat map because one rule mentions it. One procedure detected does not mean the technique is detected in all its forms.
- Using real customer data to "prove impact". Synthetic data proves the same access.
- Ending with findings and no owners or retest date.

## How this is done in industry

Mature organisations separate roles: a red team (internal or hired), a security operations centre as the blue side, detection engineers, and a control group that can stop the exercise. Purple team sessions are short and frequent, often one tactic per fortnight, and each ends with rules committed to a repository. Smaller companies buy an annual test and run their own tabletop and micro emulation sessions between them.

The trade-off is realism against safety. A covert exercise measures real response but can cause a real incident process, including late night escalations; an announced one teaches more and measures less. A recurring failure pattern is the **report that goes stale**: gaps are listed, no one is assigned, and the next test finds the same ones. Another is blue teams tuning rules to the red team's tool name instead of the behaviour.

## Check yourself

1. Why is "logged only" a different result from "not visible"?
2. Name four items that rules of engagement must contain.
3. Why does an emulation plan state expected telemetry before execution?

### Answers

1. In the first the data already exists, so a detection rule can be written; in the second you must first collect a new data source.
2. Any four of scope, time window, allowed and forbidden actions, authoriser, data handling, emergency contact, stop condition. Each limits harm or proves permission.
3. It turns the exercise into a test with a predicted result, and exposes missing logging before anything runs.

## Do this now

Write a half-page emulation plan for a fictional college library system: one objective, three ATT&CK technique identifiers checked on attack.mitre.org, the log that should show each, and one stop condition. It worked if a classmate can say for every step what evidence would count as "alerted".

## Practise it

Use the Security Lab (SOC log analysis) to practise the blue side of reading evidence, and carry the coverage table into the Cyber Security Advanced assignment. Practise offensive techniques only on intentionally vulnerable applications such as DVWA or OWASP Juice Shop in an isolated lab, with permission.

## Further study

- MITRE ATT&CK, official knowledge base: [attack.mitre.org](https://attack.mitre.org/)
- Center for Threat-Informed Defense, Adversary Emulation Library: [ctid.mitre.org](https://ctid.mitre.org/resources/adversary-emulation-library/)
- NIST SP 800-115, Technical Guide to Information Security Testing and Assessment.
