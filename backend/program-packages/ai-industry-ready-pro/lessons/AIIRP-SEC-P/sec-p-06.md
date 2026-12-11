---

id: sec-p-06
title: Vulnerability management
minutes: 75
prerequisites:

- Security principles and risk vocabulary

outcomes:

- Explain what CVE, CVSS and EPSS each measure and do not measure
- Analyse a CVSS 4.0 vector and severity rating
- Evaluate a patch queue by combining severity, exploitation evidence and exposure
- Explain how an SBOM and VEX statements support response to a new flaw

---

## Core explanation

### CVE, CVSS and EPSS

A **CVE ID** (Common Vulnerabilities and Exposures), such as `CVE-2000-12345` in a made-up example, is a public identifier for one vulnerability. IDs are assigned by the CVE Program through CVE Numbering Authorities, which include many vendors. A CVE says that a flaw exists; it does not say how dangerous it is to you. **CWE** is different: it names the type of weakness, such as CWE-89 for SQL injection.

**CVSS** (Common Vulnerability Scoring System), maintained by FIRST, describes **severity**. The current version is 4.0 (specification document version 1.2, as of December 2026). A score from 0.0 to 10.0 maps to a rating:

| Rating   | Score       |
| -------- | ----------- |
| None     | 0.0         |
| Low      | 0.1 to 3.9  |
| Medium   | 4.0 to 6.9  |
| High     | 7.0 to 8.9  |
| Critical | 9.0 to 10.0 |

A **vector string** records the choices behind the score:

```text
CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N
```

- `AV` Attack Vector: N network, A adjacent, L local, P physical.
- `AC` Attack Complexity: L or H. `AT` Attack Requirements: N none or P present (conditions needed beyond the attacker's control).
- `PR` Privileges Required: N, L, H. `UI` User Interaction: N none, P passive, A active.
- `VC`, `VI`, `VA`: impact on confidentiality, integrity and availability of the vulnerable system. `SC`, `SI`, `SA`: impact on subsequent systems.

Version 4.0 names which metric groups were used: **CVSS-B** (base only), **CVSS-BT** (adds the Threat metric Exploit Maturity), **CVSS-BE** (adds Environmental metrics, your own context) and **CVSS-BTE** (all). A published base score is usually CVSS-B, which assumes nothing about your environment.

**EPSS** (Exploit Prediction Scoring System), also from FIRST, estimates the **probability** that a published CVE will be exploited in the wild in the next 30 days, from 0 to 1, updated daily, with a percentile that ranks it against other CVEs. Model version 5 went live on 15 June 2026, so scores from before and after that date are not directly comparable. EPSS is a forecast, not proof, and it says nothing about impact.

CISA's **Known Exploited Vulnerabilities (KEV)** catalog lists CVEs with reliable evidence of exploitation and a clear remediation. Presence means act; absence does not mean safe.

### Prioritisation and SBOM

No team patches everything at once, so rank by four questions: Is it **exploited** (KEV, vendor advisory)? Is it **likely** to be (EPSS)? How **bad** is it (CVSS, ideally with your environment)? Are **you exposed** (installed, reachable from the internet, holding sensitive data, protected by a compensating control)?

Remediation options: patch, upgrade, configure the feature off, restrict network access, or remove the component. Record deadlines by priority and verify by rescanning.

An **SBOM** (Software Bill of Materials) is an inventory of the components inside software, including indirect dependencies, with names, versions and relationships. Two widely used formats are **SPDX** (ISO/IEC 5962) and **CycloneDX** (published by Ecma as ECMA-424). When a library flaw is announced, an SBOM answers "where do we run it?" in minutes. A **VEX** (Vulnerability Exploitability eXchange) statement adds whether a product is actually affected, for example "component present but the vulnerable code is not reachable". Generate SBOMs in the build pipeline so they stay true.

Handle the life of a finding as a loop, not an event: **discover** (scanners, SBOM matching, vendor advisories, reports from researchers), **triage** (is it real here, and who owns the asset), **prioritise**, **remediate** or accept with an expiry, and **verify**. Two measures show whether the loop works: the share of exploited or P1 findings fixed within their target, and the age of the oldest open one. A total count of findings mostly measures how much you scan. Remember also that a zero-day has no CVE or score yet, so containment such as restricting access to the affected service may be the only first step.

## Worked example

A fictional company, Nilgiri Pay, has four findings (identifiers invented). The program applies a written policy: P1 if known exploited and reachable from the internet; P2 if known exploited, or EPSS at least 0.1 and exposed; P3 if CVSS at least 7.0; otherwise P4.

```python runnable
findings = [
    ("F-A", 9.8, 0.02, False, False),
    ("F-B", 7.5, 0.62, True, True),
    ("F-C", 6.5, 0.35, False, True),
    ("F-D", 5.3, 0.01, False, True),
]

def priority(cvss, epss, kev, exposed):
    if kev and exposed:
        return "P1"
    if kev or (epss >= 0.1 and exposed):
        return "P2"
    if cvss >= 7.0:
        return "P3"
    return "P4"

rows = sorted((priority(*f[1:]), f[0]) for f in findings)
for p, name in rows:
    print(p, name)
```

Output:

```text
P1 F-B
P2 F-C
P3 F-A
P4 F-D
```

Look at `F-A`: critical on paper (9.8) but only 2 percent estimated exploitation probability and not reachable from the internet, so it ranks below a medium flaw `F-C` that is exposed and likely to be targeted. This is not a reason to ignore `F-A`; it has a later deadline and the exposure must be re-checked if the network changes.

The thresholds are this company's policy, not a standard. Write yours down so that two analysts reach the same answer.

Reading the vector above: network reachable, low complexity, no attack requirements, no privileges, no user interaction, high impact on all three properties of the vulnerable system. Its published rating is Critical.

## Common mistakes

- Sorting by CVSS base score only.
- Reading an EPSS probability as severity, or 0.02 as "safe".
- Treating KEV absence as proof of no exploitation.
- Scanning only servers, missing libraries inside container images and desktop tools.
- Closing a finding after patching without confirming that the service restarted and the rescan is clean.

## How this is done in industry

Teams combine asset inventory, scanners, SBOMs and ticketing with **service-level targets** per priority, and report overdue items to owners. Exceptions are recorded with a compensating control, an owner and an expiry. Dependency bots open upgrade requests automatically, and tests decide whether they merge.

A common failure pattern: the scanner produces thousands of findings, nobody owns them, and the report becomes wallpaper. The cure is to route each finding to a team, deduplicate by root cause (one base image upgrade can close hundreds) and measure time to remediate exploited flaws.

## Check yourself

1. What does EPSS 0.40 mean?
2. Why can two organisations rank the same CVE differently?
3. What question does an SBOM answer quickly?

### Answers

1. The model estimates a 40 percent probability of exploitation in the wild within the next 30 days; it says nothing about damage.
2. Exposure, asset value and compensating controls differ, which is what environmental metrics and local policy capture.
3. Which of our products contain this component and version.

## Do this now

Add a finding `F-E` with CVSS 9.1, EPSS 0.4, not in KEV, exposed. Predict its priority, then run the code. You are right if it prints P2.

## Practise it

In the Cyber Security Practitioner assignment you rank a list of findings and justify each rank. The "Security Lab" secure code review task helps you see how a single weakness becomes a finding.

## Further study

- FIRST, CVSS v4.0 specification: [first.org](https://www.first.org/cvss/v4-0/specification-document)
- FIRST, EPSS: [first.org](https://www.first.org/epss/)
- CISA Known Exploited Vulnerabilities catalog: [cisa.gov](https://www.cisa.gov/known-exploited-vulnerabilities)
