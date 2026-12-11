---

id: sec-p-01
title: SOC operations and log analysis
minutes: 75
prerequisites:

- Foundation networking and operating system basics
- Reading simple Python

outcomes:

- Explain the roles, queue and escalation path of a security operations centre
- Analyse authentication and web logs to separate noise from a real incident
- Calculate triage metrics such as alert precision and mean time to acknowledge
- Write a short, evidence-based triage note for an alert

---

## Core explanation

### SOC operations

A **security operations centre (SOC)** is the team and tooling that watches an organisation's systems, decides which signals matter and acts on them. Its output is decisions, not alerts.

The usual flow is: sources (servers, firewalls, identity provider, endpoint agents, cloud audit logs) send events to a **SIEM** (security information and event management system), which normalises them, runs detection rules and raises **alerts**. An alert is only a claim that something may be wrong. An analyst turns it into a verdict:

| Verdict              | Meaning                                      | Next step               |
| -------------------- | -------------------------------------------- | ----------------------- |
| True positive        | Real, unwanted activity                      | Open an incident        |
| Benign true positive | Rule fired correctly, activity is authorised | Close with reason, tune |
| False positive       | Rule logic was wrong for this event          | Close, fix the rule     |

Roles are often layered. A tier 1 analyst triages the queue with a documented **runbook**. A tier 2 analyst investigates what tier 1 escalates. A tier 3 analyst or threat hunter handles hard cases and writes detections. An incident commander coordinates when several teams are involved. Small organisations merge these roles, but the handover rule stays: whoever escalates writes down what was seen, what was checked and what is still unknown.

Two numbers describe the queue. **Mean time to acknowledge (MTTA)** is the average time from alert creation to an analyst taking it. **Precision** is the share of alerts that turn out to be true positives. A rule with 3 true positives in 200 alerts trains analysts to ignore it, which is how real attacks get closed unread.

In India, CERT-In's directions of 28 April 2022 require covered organisations to report listed cyber incidents within 6 hours of noticing them and to keep logs of ICT systems for a rolling 180 days within Indian jurisdiction. A SOC that cannot find yesterday's log cannot meet either duty.

### Log analysis

A **log** is a time-stamped record of an event. Before reading one, answer four questions: which system wrote it, which clock and time zone it uses, which fields can be forged by a client (the `User-Agent` header can; the connecting address seen by your server is harder to fake), and what is missing.

A typical Linux SSH line:

```text
2026-11-03T02:14:07+05:30 web01 sshd[4121]: Failed password for invalid user admin from 203.0.113.45 port 51022 ssh2
```

It gives time with offset, host, process, outcome, account name and source address. A web server access line gives address, time, request, status code and size.

Useful analysis moves:

1. **Filter** to a time window and an entity (one address, one account, one host).
2. **Aggregate**: count by address, by account, by status code.
3. **Look for sequence**: many failures followed by one success matters far more than failures alone.
4. **Pivot**: take the account from the success and look at what it did next.
5. **Compare with baseline**: is this normal for this account at this hour?

Distinguish patterns. Many passwords against one account is **brute force**. One or two common passwords against many accounts is **password spraying**, and it slips under per-account lockout. The fixes differ: lockout or delay for the first, per-source rate limits plus multi-factor authentication (MFA) for the second.

## Worked example

The program below reads a small authentication log, finds sources with many failures and checks whether any of them later succeeded.

```python runnable
from collections import defaultdict

log = """02:14:07 FAIL admin 203.0.113.45
02:14:09 FAIL test 203.0.113.45
02:14:11 FAIL meena 203.0.113.45
02:14:13 FAIL ravi 203.0.113.45
02:14:15 FAIL sunil 203.0.113.45
02:14:21 OK sunil 203.0.113.45
09:02:00 FAIL ravi 192.168.1.20
09:02:12 OK ravi 192.168.1.20
"""

fails = defaultdict(set)
count = defaultdict(int)
for line in log.splitlines():
    time, result, user, ip = line.split()
    if result == "FAIL":
        fails[ip].add(user)
        count[ip] += 1
    elif count[ip] >= 5:
        print(f"ALERT {time}: {ip} succeeded as {user} after "
              f"{count[ip]} failures on {len(fails[ip])} accounts")
for ip in sorted(count):
    print(ip, "failures:", count[ip], "distinct accounts:", len(fails[ip]))
```

Output:

```text
ALERT 02:14:21: 203.0.113.45 succeeded as sunil after 5 failures on 5 accounts
192.168.1.20 failures: 1 distinct accounts: 1
203.0.113.45 failures: 5 distinct accounts: 5
```

Read it as an analyst. The address `203.0.113.45` tried five different accounts once each in eight seconds, then logged in as `sunil` six seconds later. That is a spraying shape with a success, so it is escalated at once. The `192.168.1.20` pair is one typo from an internal host.

A triage note for the first case:

```text
Alert: auth success after multiple failures, web01
Verdict: true positive, severity high
Evidence: 203.0.113.45 failed 5 accounts 02:14:07-02:14:15, then OK as sunil 02:14:21 (IST)
Checked: no change ticket, source not in office or VPN ranges
Unknown: what the session did after login; whether other hosts saw the same source
Actions: disable sunil sessions, reset credential, block source, pull commands for the session
```

Now the metrics. Suppose a rule raised 120 alerts last month and 18 were true positives. Precision is 18 / 120 = 0.15, or 15 percent. If three alerts were acknowledged after 4, 10 and 16 minutes, MTTA is (4 + 10 + 16) / 3 = 10 minutes.

## Common mistakes

- Reading timestamps from different systems without converting to one time zone, so cause appears after effect.
- Blocking the address and closing the ticket although the password was already guessed. The account is the problem now.
- Calling something a false positive because it is common. A scanner that fails all day can still succeed once.
- Treating missing logs as evidence of no activity. It is evidence of no visibility.
- Writing "looks suspicious" with no data. Another analyst must be able to repeat your reasoning.

## How this is done in industry

Teams keep runbooks per alert type, so a new analyst performs the same checks as a senior one. They review noisy rules weekly and record why each was tuned. Larger organisations use **SOAR** (security orchestration, automation and response) to enrich alerts automatically, for example by adding the account owner and recent sign-in history, while keeping destructive actions such as disabling accounts behind a human decision. The trade-off is speed against the harm of a wrong automatic action.

A recurring failure pattern, described generally: a log source silently stops sending after a server upgrade, no one notices because a quiet dashboard looks healthy, and the gap is found only during an incident. Mature teams alert on the **absence** of expected events and test detections with planned, authorised exercises.

## Check yourself

1. Why does per-account lockout stop brute force better than password spraying?
2. An alert fired because an administrator ran an approved backup script. What is the verdict and what do you do?
3. Why record the time zone of every log source?

### Answers

1. Brute force piles failures onto one account, so a per-account counter trips. Spraying spreads one or two guesses over many accounts, so each counter stays low; you need per-source and global detection plus MFA.
2. A benign true positive. The rule saw what it was written to see. Close it with the change reference and consider a narrow exception for that account, host and time window.
3. Events can only be ordered correctly on one timeline. A five and a half hour offset can reverse cause and effect.

## Do this now

Extend the Python program so that it also prints an alert when more than three distinct accounts fail from one address, even with no success. You know it works when only `203.0.113.45` is flagged and the output names five accounts.

## Practise it

Open the AI Skills Lab, choose "Security Lab" and complete the SOC log analysis task. Write a triage note in the format above for what you find. This also prepares you for the Cyber Security Practitioner assignment. Use only the lab data; testing any real system needs written authorisation.

## Further study

- NIST SP 800-92, Guide to Computer Security Log Management.
- CERT-In Directions under section 70B(6) of the IT Act, 28 April 2022.
- OWASP Logging Cheat Sheet.
