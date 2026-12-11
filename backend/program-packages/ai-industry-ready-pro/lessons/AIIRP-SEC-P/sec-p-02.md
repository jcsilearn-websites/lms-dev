---

id: sec-p-02
title: MITRE ATT&CK
minutes: 75
prerequisites:

- SOC operations and log analysis

outcomes:

- Explain the difference between tactics, techniques and sub-techniques in ATT&CK
- Apply ATT&CK mapping to an incident timeline using evidence for each mapping
- Analyse detection coverage to find gaps without over-reading the matrix

---

## Core explanation

### Tactics and techniques

**MITRE ATT&CK** is a public knowledge base of adversary behaviour observed in the real world. It gives defenders a shared vocabulary: instead of "the attacker did something with passwords", you write `T1110.003 Password Spraying` and every team knows what you mean.

It has a hierarchy:

- A **tactic** is the adversary's goal at a point in time (why). Enterprise tactics have IDs such as `TA0006` (Credential Access).
- A **technique** is a way of reaching that goal (how), such as `T1110` Brute Force.
- A **sub-technique** is a more specific way, such as `T1110.003` Password Spraying.
- A **procedure** is the exact implementation seen in a particular intrusion.

As of December 2026 the current release is version 20.1 (it started on 13 October 2026). The Enterprise matrix lists 15 tactics: Reconnaissance, Resource Development, Initial Access, Execution, Persistence, Privilege Escalation, Stealth, Defense Impairment, Credential Access, Discovery, Lateral Movement, Collection, Command and Control, Exfiltration and Impact. Releases in 2026 replaced the old "Defense Evasion" tactic with **Stealth** (`TA0005`) and **Defense Impairment** (`TA0112`), so older articles and tool exports may use names or IDs that have since changed. Always note the version you mapped against.

Two points that students often miss:

- Tactics are **not** a fixed sequence. An intrusion can skip some, repeat others and move back and forth.
- A technique can belong to more than one tactic. `T1078` Valid Accounts appears under Initial Access, Persistence, Privilege Escalation and Stealth, because a stolen legitimate account serves all four goals. Which tactic you choose depends on what the activity achieved in that moment.

Each technique page describes the behaviour, gives mitigations and suggests how it can be detected. The detection and mitigation sections are the useful part for a defender.

### Mapping incidents to ATT&CK

Mapping means labelling observed behaviour with techniques. A disciplined method:

1. Build the **timeline** from logs first, with no labels.
2. For each action, ask what the adversary achieved (the tactic).
3. Choose the technique that matches the **observed behaviour**, not the tool name or your guess about intent.
4. Record the evidence (log source, time, field) and your confidence.
5. Leave unmapped what you cannot support. "Unknown how the password was obtained" is a valid and useful line.

Mapping is used to communicate, to compare incidents, to plan detections and to find gaps. It is not a score.

## Worked example

A fictional retailer, Kaveri Retail, records this sequence. Hosts and addresses are invented.

```text
10:02  mail gateway: message with link to login-kaveri.example.com delivered to r.iyer
10:09  proxy: r.iyer visits the link
10:41  identity provider: successful sign-in as r.iyer from 198.51.100.23, new country
10:44  mailbox audit: inbox rule created, forwards mail to ext@example.net
11:15  file share audit: r.iyer reads 340 files in finance folder
11:30  proxy: 600 MB uploaded to a file hosting site from r.iyer laptop
```

| Time  | Observation                | Tactic         | Technique                            | Confidence |
| ----- | -------------------------- | -------------- | ------------------------------------ | ---------- |
| 10:02 | Link by email              | Initial Access | T1566.002 Spearphishing Link         | High       |
| 10:41 | Sign-in with real password | Initial Access | T1078 Valid Accounts                 | Medium     |
| 10:44 | Forwarding rule            | Collection     | T1114.003 Email Forwarding Rule      | High       |
| 11:15 | Bulk file reads            | Collection     | T1039 Data from Network Shared Drive | Medium     |
| 11:30 | Upload to hosting site     | Exfiltration   | T1567 Exfiltration Over Web Service  | Medium     |

Notice the honesty in the table. The 10:09 visit does not prove the password was typed into the page, so no credential technique is claimed. The upload volume is known but the content is not, so confidence is medium.

Now measure **coverage**. Suppose the team has a rule for the new-country sign-in and a rule for the forwarding rule, but nothing for bulk reads or large uploads.

```python runnable
observed = {
    "T1566.002": "mail filter alert",
    "T1078": "new country sign-in rule",
    "T1114.003": "forwarding rule alert",
    "T1039": None,
    "T1567": None,
}
covered = [t for t, d in observed.items() if d]
gaps = [t for t, d in observed.items() if not d]
print(f"covered {len(covered)} of {len(observed)} "
      f"({100 * len(covered) // len(observed)}%)")
print("gaps:", ", ".join(gaps))
```

Output:

```text
covered 3 of 5 (60%)
gaps: T1039, T1567
```

The gaps tell you where to invest: file access volume alerting and egress (outbound data) monitoring. The 60 percent figure is only about this incident. It says nothing about how well those three rules catch other procedures of the same technique.

## Common mistakes

- Mapping by tool: "they used a script, so it is Command and Scripting Interpreter" without looking at what the script achieved.
- Forcing every event into the matrix, including normal administration.
- Treating a coloured coverage heat map as proof of security. A cell can be green because one narrow rule exists.
- Reading tactics as steps that happen in order.
- Quoting technique IDs from memory. Revoked or renamed IDs cause confusion; check the site and state the version.

## How this is done in industry

SOC teams tag detection rules with technique IDs so each alert already carries context. Threat intelligence teams describe groups by the techniques they have used, which lets a bank or hospital prioritise the behaviour relevant to its sector. Purple team exercises (defenders and authorised testers working together) pick a handful of techniques, perform harmless simulations inside an agreed scope, and check whether alerts appear.

The ATT&CK Navigator is a common tool for drawing coverage layers. A common failure pattern is the vanity heat map: a team reports a high percentage of covered techniques to management, yet most rules are untested or disabled. Better reporting says which techniques were **tested** this quarter and what was seen.

## Check yourself

1. What is the difference between a tactic and a technique?
2. Why can one technique appear under several tactics?
3. A log shows a sign-in with a correct password from an unusual place. Can you map "Phishing"?

### Answers

1. A tactic is the goal (why); a technique is the method (how) used to reach it.
2. The same behaviour can serve different goals. A stolen account can give entry, keep access or raise privilege.
3. Not from that log alone. It supports Valid Accounts. Phishing needs evidence such as the delivered message.

## Do this now

Take the timeline above and add a line at 11:50: "audit log forwarding disabled on the laptop's security agent". Choose a tactic for it and look up the technique on the ATT&CK site. You are right if you chose Defense Impairment and found a technique about disabling or modifying tools (check the current ID on the site).

## Practise it

In the "Security Lab", after the SOC log analysis task, write the ATT&CK mapping table for the activity you found, with evidence and confidence per row. The Cyber Security Practitioner assignment asks for the same table.

## Further study

- MITRE ATT&CK, Enterprise matrix and version history: [attack.mitre.org](https://attack.mitre.org/resources/versions/)
- MITRE ATT&CK Navigator documentation.
- MITRE ATT&CK, "Getting Started" resources on mapping.
