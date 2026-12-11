---

id: sec-a-03
title: Malware analysis concepts
minutes: 90
prerequisites:

- Processes, files and basic networking

outcomes:

- Compare static and dynamic analysis and the limits of each
- Analyse a sandbox report to separate indicators from behaviours
- Apply safe handling rules to a suspected sample
- Evaluate how much confidence an analysis finding deserves

---

## Core explanation

This lesson is about concepts, triage and defence. It does not teach how to write, modify or hide malicious software, and you will not handle live samples here.

### Why analyse at all

When a suspicious file appears, defenders need answers in a particular order: Is it malicious? What does it do to our systems and data? How do we find other infected machines? What stops it? Analysis is a means to those answers, not a hobby of reading every instruction. Common categories describe behaviour, and one sample can belong to several: ransomware (denies access to data and demands payment), information stealer (collects credentials or files), remote access trojan (gives an operator control), worm (spreads without user action), loader (brings in further components).

### Static and dynamic analysis concepts

**Static analysis** examines the file without running it. Typical steps: compute a cryptographic hash and look it up; identify the true file type from its header, not its extension; read metadata such as compile time and signature; look at readable strings and the list of imported library functions; and, for deeper work, disassemble or decompile. Its strength is safety and coverage of code that might not run. Its weakness is that **packing** (compressing or encrypting the real code) and obfuscation can leave little to read. A very high entropy (randomness) of a section is a hint of packing, not proof of malice, since legitimate installers also compress.

**Dynamic analysis** runs the sample in an instrumented, isolated environment and records processes, file and registry changes, and network requests. It shows what actually happened, including what packed code does after it unpacks. Its weakness is that it shows **only the paths executed**: a sample may wait for a date, a user action or a particular environment, so a quiet report does not mean a harmless file.

| Question                 | Static     | Dynamic             |
| ------------------------ | ---------- | ------------------- |
| Runs the code            | No         | Yes, isolated       |
| Sees packed logic        | Poorly     | Often               |
| Sees unexecuted branches | Possibly   | No                  |
| Main risk                | Misreading | Containment failure |

Analysts combine them: static triage to form questions, dynamic runs to test them, deeper static work on what remains.

### Indicators and behaviours

An **indicator of compromise** (IOC) is a concrete observable: a file hash, a domain, an address, a file name. A **behaviour** is what is done: "an office document process starts a script interpreter, which creates a scheduled task". Indicators are precise and cheap for an adversary to change; a recompiled file has a new hash. Behaviours change less often and generalise better, but they match legitimate activity more often and need tuning. Reports should give both and map behaviours to MITRE ATT&CK techniques. **YARA** is the widely used rule language for matching files by patterns; detection of behaviour in logs is covered in the lesson on detection engineering.

### Safe handling

Treat every suspected sample as live.

- Do not open, double click or preview it on a work or personal machine, and do not email it as an ordinary attachment.
- Store and transfer it in a password-protected archive with a clearly marked name, following your organisation's procedure, so that scanners and curious colleagues do not trigger it.
- Analyse only in a dedicated virtual machine with no shared folders or clipboard, a snapshot to revert to, and **no route to production or the internet**. A simulated network service can answer requests.
- Remember that isolation can fail; keep the host patched and dedicated.
- Think before uploading to a public scanning service: the file may contain your organisation's data, and others can see that it was seen, which can warn the adversary.
- Record hash, source, time and every person who held it (chain of custody).
- Analyse only samples you are authorised to hold.

### Confidence

State how you know. "The file contains the string of a domain" is weaker than "the process was observed resolving that domain". "Attributed to group X" is usually the weakest claim, because tools are shared and copied. Write findings as _observed_, _inferred_ or _unknown_.

## Worked example

A sandbox report for a file received by a clerk at a fictional insurer.

```text
file: invoice_0912.pdf.exe   size: 412 KB   signed: no
sha256: 3f1a... (truncated, example)
static : PE header, section .x1 entropy 7.91, few imports
dynamic: 00:03 creates %APPDATA%\svc\upd.exe (copy of itself)
         00:04 creates scheduled task "WinUpdateChk" at logon
         00:09 DNS A? cdn-sync.example.test -> 198.51.100.23
         00:10 HTTPS to 198.51.100.23 every 60s
         00:12 reads browser profile "Login Data"
```

Reasoning:

1. The double extension `.pdf.exe` and the PE header show it is a program posing as a document.
2. Entropy 7.91 out of a maximum of 8 for bytes, with few imports, suggests packing, so static strings will mislead.
3. Behaviours: persistence through a scheduled task, periodic outbound contact (beaconing), and access to stored browser credentials. This fits an information stealer, as an _inference_.
4. Indicators to search for across the estate: the hash, the file path, the task name, the domain and the address.
5. Response actions follow from behaviour: isolate the host, and **reset every credential saved in that user's browser** and revoke their sessions, because cleaning the machine does not recall what was read.

A small script shows why a hash is brittle: one changed byte gives an unrelated value.

```python runnable
import hashlib
a = b"harmless example content v1"
b = b"harmless example content v2"
ha, hb = hashlib.sha256(a).hexdigest(), hashlib.sha256(b).hexdigest()
same = sum(x == y for x, y in zip(ha, hb))
print(ha[:16])
print(hb[:16])
print(f"matching hex positions: {same} of {len(ha)}")
```

Output:

```text
0b1a33d24e391e97
f157103edf2e2330
matching hex positions: 3 of 64
```

## Common mistakes

- Concluding "clean" because one scanner found nothing or the sandbox was quiet.
- Trusting the file extension or icon.
- Giving the virtual machine internet access "just to see".
- Uploading a document containing customer data to a public service.
- Removing the file and closing the ticket, without resetting stolen credentials or searching other hosts.

## How this is done in industry

Most analysts do **triage**: automated sandbox plus a short manual review to extract indicators and behaviours, then hand containment to incident responders. A smaller number of reverse engineers handle novel samples. Endpoint detection and response tools supply the process tree that often makes a live sample unnecessary. Threat intelligence is shared with sector groups and CERT-In in structured form.

The trade-off is speed against depth: an hour of triage that contains the spread usually beats a week of perfect understanding. A typical failure pattern is an **indicator-only response**: the organisation blocks one hash and domain, a rebuilt variant arrives, and the shared behaviour was never monitored.

## Check yourself

1. Why can a quiet dynamic run be misleading?
2. Give one indicator and one behaviour from the report above.
3. Why isolate the analysis machine from the internet?

### Answers

1. Only executed paths are observed, and a sample may wait for conditions that the sandbox does not meet.
2. Indicator: the domain `cdn-sync.example.test`. Behaviour: creating a logon task to persist.
3. It prevents the sample from reaching its operator, spreading, or causing harm to others.

## Do this now

Rewrite the sandbox report as five findings, each marked observed or inferred, with one response action each. It worked if no inferred statement is worded as certain.

## Practise it

Use the Security Lab (SOC log analysis) to hunt for behaviours in logs, and write the triage section of the Cyber Security Advanced assignment. Never download real malware to a personal computer.

## Further study

- NIST SP 800-83 Rev. 1, Guide to Malware Incident Prevention and Handling for Desktops and Laptops.
- MITRE ATT&CK: [attack.mitre.org](https://attack.mitre.org/)
- YARA official documentation.
