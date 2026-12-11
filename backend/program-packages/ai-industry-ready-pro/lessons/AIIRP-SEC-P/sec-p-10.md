---

id: sec-p-10
title: Incident response and digital forensics basics
minutes: 75
prerequisites:

- SOC operations and log analysis

outcomes:

- Explain incident response activities and how they relate to NIST guidance
- Apply containment and evidence preservation in a sensible order
- Calculate and record file hashes to demonstrate evidence integrity
- Write an incident timeline and a post-incident review that separates facts from guesses

---

## Core explanation

### Incident response basics

An **incident** is an event that harms or threatens confidentiality, integrity or availability, or breaks policy. **Incident response (IR)** is the planned way to handle it.

The classic lifecycle, from NIST SP 800-61 Revision 2, is still widely used in training: preparation; detection and analysis; containment, eradication and recovery; post-incident activity. **Revision 3** (April 2025) replaced it with a profile of the NIST Cybersecurity Framework 2.0, which places incident response inside ongoing risk management across the functions Govern, Identify, Protect, Detect, Respond and Recover. The practical message: preparation and learning are not side tasks.

- **Prepare**: asset inventory, logging, backups that you have tested restoring, contact list, playbooks, authority to act.
- **Detect and analyse**: confirm, classify severity, scope (which accounts, hosts, data).
- **Contain**: stop the spread. Isolate a host from the network, disable an account, revoke sessions and keys.
- **Eradicate**: remove the cause, for example the vulnerable component or the rogue account.
- **Recover**: restore from known good state, watch closely.
- **Learn**: blameless review with actions and owners.

Communication matters: one incident commander, a log of decisions with times, and a channel the attacker cannot read. In India, listed incidents must be reported to CERT-In within 6 hours of noticing them (directions of April 2022). Personal data breaches may also carry duties under the DPDP Act; involve legal staff early.

### Digital forensics basics

**Digital forensics** is the collection and analysis of digital evidence so that conclusions can be trusted. NIST SP 800-86 describes four phases: **collection**, **examination**, **analysis** and **reporting**.

Principles:

- **Order of volatility**: collect what disappears first. RFC 3227 gives an example order: registers and cache; routing and ARP tables, process table, kernel statistics and memory; temporary file systems; disk; remote logging and monitoring data; physical configuration and topology; archival media.
- **Do not alter the original**. Work on copies or forensic images. Powering off loses memory; for many cases isolate from the network instead, and decide with your playbook.
- **Hash** evidence (for example SHA-256) when collected. A matching hash later shows the file is unchanged.
- **Chain of custody**: who collected what, when, where it was stored, who accessed it.
- **Record time zones and clock offsets**.

Forensics and recovery can pull in different directions: reimaging a server fast destroys evidence. Capture first when the situation allows.

Severity decides urgency and who is woken. A simple scale combines the sensitivity of what is affected with how far it has spread: a single phished account with no sensitive access is lower than a compromised server holding personal data. Write the criteria in advance so nobody argues at 3 a.m. Evidence sources differ too: endpoint data shows processes and files, identity logs show sign-ins, network and proxy logs show connections, and cloud audit logs show control-plane changes. Cross-checking two independent sources raises confidence far more than reading one source twice.

Keep a timeline from the first minute, with the time zone stated for every entry and the source of each fact. Record who did what and why, including decisions that later turned out to be wrong. Work on copies of evidence, record a hash of each copy when it is made, and limit who can handle the originals. After the incident, turn the timeline into a short review that lists causes and actions with owners, without blaming individuals.

## Worked example

A fictional company, Sahyadri Logistics, finds a web server making outbound connections to an unknown address.

```text
2026-11-20 09:12 IST  alert: web02 connects to 203.0.113.90:443 every 60 s
09:15  analyst confirms: not a known vendor; process runs from a temporary folder
09:20  commander appointed; severity high
09:24  host isolated at the firewall (kept powered on)
09:30  memory image and process list collected
09:55  disk image taken; hashes recorded
10:10  web server logs copied from central log store
11:30  entry point identified: unpatched upload component (high confidence)
```

Why this order: isolation stops communication while keeping memory; memory is volatile, so it is captured before disk; central logs are already off the host and cannot have been altered by it.

Hashing shows integrity. The program hashes the evidence, copies it and detects a one-character change.

```python runnable
import hashlib

def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

original = b"09:12 web02 -> 203.0.113.90:443\n"
copy = bytes(original)
tampered = original.replace(b"09:12", b"09:13")

print("original", sha256(original)[:16])
print("copy ok ", sha256(copy) == sha256(original))
print("tampered", sha256(tampered) == sha256(original))
```

Output:

```text
original 01e383316671d6d2
copy ok  True
tampered False
```

A chain of custody entry:

```text
Item: E-01 memory image of web02
Collected: 2026-11-20 09:30 IST by P. Nair using the approved tool
SHA-256: recorded in case file at collection
Stored: encrypted case share, access list: P. Nair, S. Rao
Transfers: 2026-11-20 14:00 copy to analyst workstation, hash verified
```

A post-incident review separates evidence from belief:

```text
Fact: the upload component version had a published fix 40 days before the incident.
Fact: outbound connections from web02 were not restricted.
Assumption (unverified): no data left the server. Egress volume logs are incomplete.
Actions: patch window of 7 days for internet-facing components (owner: platform lead);
default-deny egress for web servers (owner: network lead); log egress volume.
```

## Common mistakes

- Switching the machine off first, losing memory and running processes.
- Logging into a suspect host with a powerful administrator account, exposing those credentials.
- Restoring from a backup that already contains the attacker's changes.
- Announcing conclusions early, then repeating them as fact.
- Reviews that blame a person instead of fixing the system.

## How this is done in industry

Organisations write **playbooks** for common cases (account takeover, malware on a laptop, ransomware, lost device) and rehearse them in tabletop exercises. Endpoint detection tools let responders isolate a machine remotely. Larger organisations keep a retainer with a specialist forensics firm for serious cases and involve legal and communications teams.

A common failure pattern: backups exist but have never been restored, and during an outage they prove incomplete or too slow. Another is a response plan stored only on the file server that is now encrypted. Keep an offline copy of contacts and steps.

## Check yourself

1. Why collect memory before disk?
2. What does a matching hash prove, and what does it not?
3. Why isolate rather than power off, in many cases?

### Answers

1. Memory is far more volatile and is lost on shutdown, along with processes and network connections.
2. It shows the data is unchanged since the hash was taken; it does not show the data was true or complete before that.
3. It stops communication and spread while keeping volatile evidence.

## Do this now

Write a six-line timeline for a phished mailbox with one containment action, and mark each line "fact" or "assumption". It works when every fact names the log it came from.

## Practise it

Use the "Security Lab" SOC log analysis task as the detection stage, then write the timeline and review in the Cyber Security Practitioner assignment.

## Further study

- NIST SP 800-61 Rev. 3: [csrc.nist.gov](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- NIST SP 800-86, Guide to Integrating Forensic Techniques into Incident Response.
- RFC 3227, Guidelines for Evidence Collection and Archiving: [rfc-editor.org](https://www.rfc-editor.org/rfc/rfc3227.txt)
