---

id: sec-a-02
title: Incident response lifecycle and playbooks
minutes: 90
prerequisites:

- Reading Linux and web server logs

outcomes:

- Explain how NIST SP 800-61 Rev. 3 organises incident response around CSF 2.0
- Design a playbook with triggers, decision points, owners and evidence steps
- Analyse a log timeline to scope an incident and choose containment
- Evaluate reporting duties and timing for an incident in India

---

## Core explanation

### NIST SP 800-61

NIST Special Publication **800-61 Revision 3**, _Incident Response Recommendations and Considerations for Cybersecurity Risk Management_, was published in April 2025 and supersedes Revision 2, the 2012 handling guide. As of December 2026 it is the current revision. If your textbook shows the four-phase circle (Preparation; Detection and Analysis; Containment, Eradication and Recovery; Post-Incident Activity), that is the **old** model.

Revision 3 is a **Community Profile** of the NIST Cybersecurity Framework (CSF) 2.0. It places incident response inside ongoing risk management and uses the six CSF Functions.

| Layer       | CSF 2.0 Functions         | Role in incident response                      |
| ----------- | ------------------------- | ---------------------------------------------- |
| Preparation | Govern, Identify, Protect | Prevent some incidents, get ready for the rest |
| Improvement | Identify (ID.IM)          | Lessons from every activity, at any time       |
| Response    | Detect, Respond, Recover  | Find, manage, contain, restore                 |

NIST's mapping from the old phases is: Preparation to Govern, Identify and Protect; Detection and Analysis to Detect plus the Improvement category; Containment, Eradication and Recovery to Respond, Recover and Improvement; Post-Incident Activity to Improvement. Two ideas drive the change. Recovery now often takes weeks, so response is not a short side activity; and lessons should be shared when they are learned, not saved for a meeting after everything ends. NIST also says an organisation may use whatever life cycle model suits it.

### Incident playbooks

A **playbook** is the written procedure for one incident type, such as a phished account or an exposed access key. A good one contains:

1. **Trigger**: the alert or report that starts it.
2. **Severity rules**: facts that raise or lower priority (data type, privilege of the account, spread).
3. **Roles**: incident commander, investigator, communications, scribe, legal or privacy contact.
4. **Triage questions** that decide whether this is real.
5. **Containment options with their costs**, and who may approve each.
6. **Evidence steps**, done before anything destroys them.
7. **Eradication and recovery checks**: how you know the access is gone.
8. **Notification duties** with deadlines.
9. **Exit criteria** and the follow-up owner.

Order of evidence matters. Memory, running processes and network connections disappear on reboot, while disk contents and central logs survive longer. This is the **order of volatility**. Record who collected what and when, and hash collected files, so that the chain of custody can be shown later.

Containment is a trade-off. Isolating a server stops spread and also stops the business; disabling one session keeps the attacker unaware for a shorter time than watching them, but watching risks more loss. The playbook should say who decides.

### Reporting duties in India

The CERT-In Directions of 28 April 2022 require covered entities (service providers, intermediaries, data centres, bodies corporate and government organisations) to report the cyber incidents listed in their Annexure I to CERT-In **within 6 hours** of noticing them or being told of them. They also require logs of ICT systems to be kept for a rolling 180 days within Indian jurisdiction. Separately, the Digital Personal Data Protection Rules 2025, notified in November 2025 with phased compliance over eighteen months, set personal data breach duties: tell affected people and the Data Protection Board without delay, with detailed information to the Board within 72 hours or a longer period the Board allows. Check which provisions are in force on the date of your incident, and involve legal counsel.

> **Warning:** The 6-hour clock starts at noticing, not at finishing the investigation. A first report can carry what is known and be supplemented later.

### Preparing before the incident

A playbook that has never been tried is a guess. Run a tabletop exercise at least for the most likely incident types: read out a scenario, let each role say what they would do, and note where nobody knows who decides or where a log is missing. Fix those gaps and repeat. Keep contact details and the playbook somewhere that still works if the main systems are down.

## Worked example

Alert at Meghdoot Finserve (fictional): "successful sign-in after many failures". The log excerpt, already merged from the identity provider and the web server:

```text
2026-12-02T01:12:04Z auth FAIL user=r.nair src=203.0.113.45 (x38 in 90s)
2026-12-02T01:13:40Z auth OK   user=r.nair src=203.0.113.45 mfa=none
2026-12-02T01:14:02Z app  GET  /admin/export-preview user=r.nair 200
2026-12-02T01:15:31Z app  POST /admin/api-keys user=r.nair 201 key=FAKE-KEY-000
2026-12-02T01:21:10Z app  GET  /export/customers user=r.nair 200 bytes=48211932
2026-12-02T01:30:00Z soc  alert raised
```

Analysis, step by step:

1. **Dwell before alert**: 01:30:00 minus 01:13:40 is 16 minutes 20 seconds.
2. **Scope**: one account, one source, but a **new API key** was created. Disabling the password alone would leave the key working.
3. **Data**: about 48 MB of customer export, so personal data is likely involved and privacy duties are in play.
4. **Containment order**: save the logs; revoke the new key; revoke all sessions of `r.nair`; reset the credential and enrol MFA; block the source address (a weak control, since it is easy to change).
5. **Root cause**: no MFA on an account with admin export rights, and no rate limit on failed sign-in.
6. **Clock**: noticed at 01:30 UTC (07:00 IST), so a 6-hour CERT-In report, if the category applies, is due by 07:30 UTC (13:00 IST).

## Common mistakes

- Rebooting or reimaging first, which destroys volatile evidence and sometimes the only record of scope.
- Resetting the password and forgetting sessions, API keys, tokens and mail forwarding rules.
- Teaching or following the four-phase model as the current NIST guidance.
- Treating "no evidence of exfiltration" as "no exfiltration" when the logs that would show it were never collected.
- Writing a playbook that names people who left, with no out-of-band contact method.

## How this is done in industry

A security operations centre triages alerts in tiers, and a named incident commander runs serious cases so that investigators can investigate. Teams use a ticket or case system for the timeline, an endpoint detection tool to isolate hosts, and a security information and event management (SIEM) platform to search. They rehearse with tabletop exercises and measure time to detect and time to contain.

Post-incident reviews are written without blame, because people who fear punishment hide mistakes and the organisation stops learning. A common failure pattern is **partial eradication**: the visible account is cleaned while a second persistence point (a key, a scheduled job, an OAuth grant) remains, and the incident "returns".

## Check yourself

1. Where do lessons learned sit in the Rev. 3 model?
2. Why was revoking the API key listed separately from the password reset?
3. What starts the CERT-In 6-hour period?

### Answers

1. In the Improvement category (ID.IM) of Identify, fed by all Functions continuously, because learning should not wait for closure.
2. A key is an independent credential and keeps working after a password change.
3. Noticing the incident, or being brought to notice of it, not the end of investigation.

## Do this now

Write a one-page playbook for "access key found in a public repository" with trigger, three triage questions, containment with approver, evidence steps and exit criteria. It worked if a classmate can follow it without asking you anything.

## Practise it

Use the Security Lab (SOC log analysis) to build a timeline from logs, then apply a playbook in the Cyber Security Advanced assignment.

## Further study

- NIST SP 800-61 Rev. 3: [csrc.nist.gov](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- CERT-In Directions of 28 April 2022: [cert-in.org.in](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)
- NIST SP 800-86, Guide to Integrating Forensic Techniques into Incident Response.
