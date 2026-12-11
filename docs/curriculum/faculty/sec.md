# Teaching notes: Cyber Security and Ethical Hacking

For college faculty. Hours are lesson hours from the blueprint; lab and assignment time is extra. Law and standard versions are as of December 2026: check them before class.

**Rule for every class.** Testing needs written authorisation. Practise only on the platform labs or on isolated, intentionally vulnerable applications (DVWA, OWASP Juice Shop, WebGoat). Use only fictional organisations and documentation or private addresses. Say this in the first hour and ask students to acknowledge it.

## Foundation (AIIRP-SEC-F, 8 hours)

### Module 1: Principles, networks and operating systems (sec-f-01 to 03, 3 hours)

**Misconceptions to correct**
- Every weakness is a risk. Risk needs an asset, a threat and a weakness.
- A padlock means a site is honest.
- `401` and `403` are the same.
- `chmod 777` is a fix.

**Demonstrations**
- Score three risks for a fictional library portal and decide: treat, transfer, avoid or accept.
- Read a prepared DNS and TLS exchange; show Linux permission bits.

**Discussion prompts**
- Which part of the CIA triad does an attendance system most need?

**Pacing.** One hour each. Check IP addressing before sec-f-02.

### Module 2: Cryptography, authentication and OWASP (sec-f-04 to 06, 3 hours)

**Misconceptions to correct**
- Passwords should be encrypted. They should be hashed with a slow, salted password function.
- A JWT is secret, or may be trusted after decoding without verification.
- An access token proves identity.
- The OWASP Top 10 is complete. Injection is A05 in the 2025 edition.

**Demonstrations**
- Hash the same password twice with different salts.
- Decode a sample token with fake claims and show that anyone can read it.

**Discussion prompts**
- Why does an e-mail-only reset weaken strong MFA?

**Pacing.** Give signatures and certificates one clear diagram; avoid heavy mathematics.

### Module 3: Social engineering and law (sec-f-07 to 08, 2 hours)

**Misconceptions to correct**
- Phishing is spotted by bad spelling.
- A DMARC pass means the message is honest.
- "I only looked" is lawful.
- CERT-In reporting and DPDP breach intimation are the same duty.

**Demonstrations**
- Walk through headers of a fictional message.
- Draft a responsible-disclosure e-mail together.

**Discussion prompts**
- You find another student's marks by changing a number in a URL. What do you do next?

**Pacing.** Never blame a student who shares a real mistake. State that the law lesson is not legal advice.

## Practitioner (AIIRP-SEC-P, 13.75 hours)

### Module 1: SOC, ATT&CK, threat modelling and injection (sec-p-01 to 04, 5 hours)

**Misconceptions to correct**
- Blocking the address closes a password-guessing case, even after a success.
- ATT&CK tactics are steps in a fixed order; a green heat map means safety.
- Filtering characters prevents injection. Use parameterised queries and output encoding.

**Demonstrations**
- Build a timeline from two logs after converting to one time zone (Security Lab SOC log analysis).
- STRIDE on a three-box data-flow diagram.
- Vulnerable-versus-parameterised query in a local database, as a defence example only.

**Discussion prompts**
- What does the absence of a log tell you?

**Pacing.** 75 minutes each.

### Module 2: Access control, vulnerabilities, cloud and network (sec-p-05 to 08, 5 hours)

**Misconceptions to correct**
- Hiding a button or using random ids fixes access control.
- CVSS base score alone sets priority; a low EPSS value means safe.
- Deleting a committed key removes it. Revoke it.
- Encrypted traffic cannot be analysed at all.

**Demonstrations**
- Add the ownership check to a short request handler.
- Rank five fictional findings using severity, exploitation evidence and exposure.
- Read an IAM policy line by line and remove a wildcard.

**Discussion prompts**
- You can patch only two of five this week. Which, and who accepts the rest?

**Pacing.** Check lab isolation before any vulnerable application is started.

### Module 3: Secure code, incident response and hardening (sec-p-09 to 11, 3.75 hours)

**Misconceptions to correct**
- A clean scan or passing tests means secure code.
- Switch off a suspect machine first. This loses memory evidence.
- Disable SELinux or AppArmor when something breaks.

**Demonstrations**
- Secure code review exercise in the Security Lab, with each finding tied to a line.
- A chain-of-custody record and a file hash.

**Discussion prompts**
- What makes a post-incident review blameless but still useful?

**Pacing.** Test key-based login before disabling passwords in the hardening lab.

## Advanced (AIIRP-SEC-A, 16.5 hours)

### Module 1: Teaming, incident response, malware concepts and containers (sec-a-01 to 04, 6 hours)

**Misconceptions to correct**
- A red team exercise is a long penetration test.
- NIST SP 800-61 still means the four-phase Revision 2. Revision 3 (April 2025) supersedes it.
- One scanner finding nothing means a file is clean.
- A container is as strong a boundary as a virtual machine; base64 protects a Secret.

**Demonstrations**
- Tabletop incident with role cards.
- Read a deployment file for privileged settings.

**Discussion prompts**
- Who can authorise taking a production system offline at 2 a.m.?

**Pacing.** Malware is concepts only. No live samples and no malware code in class.

### Module 2: Cloud, supply chain, AI security and detection (sec-a-05 to 08, 6 hours)

**Misconceptions to correct**
- The cloud provider secures my configuration.
- Signing without verification protects the supply chain.
- A system prompt stops prompt injection.
- Excluding a whole user or host is good tuning.

**Demonstrations**
- Map one assistant's threats to the OWASP list for LLM applications and say which edition you cite (the course uses 2025; a 2026 edition exists).
- Write a Sigma-style rule, test that it fires, then narrow one false positive.

**Discussion prompts**
- Which action of an AI assistant needs approval outside the model?

**Pacing.** 90 minutes each.

### Module 3: Zero trust, governance and careers (sec-a-09 to 11, 4.5 hours)

**Misconceptions to correct**
- Zero trust is a product.
- "ISO 27001 certified" covers the whole organisation; SOC 2 is a certificate.
- Multiplying ordinal scores gives money.

**Demonstrations**
- An expected-loss calculation with ranges, not one precise figure.

**Discussion prompts**
- Explain a technical finding to a director in four sentences with one decision to take.

**Pacing.** Check certification exam versions before sec-a-11.

## Syllabus summary for the Board of Studies

**Cyber Security and Ethical Hacking** (DRAFT for the Board of Studies)

**Objectives**

1. Explain how systems are attacked and defended.
2. Detect, investigate and fix weaknesses in an authorised, isolated setting.
3. Relate technical risk to law, ethics and governance.

**Course outcomes**

| Course      | CO  | Bloom level | Outcome                                                                                       |
| ----------- | --- | ----------- | --------------------------------------------------------------------------------------------- |
| AIIRP-SEC-F | CO1 | understand  | Explain security principles, networks, operating systems and cryptography as they affect risk |
| AIIRP-SEC-F | CO2 | analyze     | Read traffic and log excerpts and identify common weaknesses and phishing                     |
| AIIRP-SEC-F | CO3 | apply       | Apply the law, ethics, authorisation and disclosure rules that govern security work           |
| AIIRP-SEC-P | CO1 | analyze     | Analyse logs and incidents and map them to adversary techniques                               |
| AIIRP-SEC-P | CO2 | create      | Produce a threat model and a prioritised remediation plan                                     |
| AIIRP-SEC-P | CO3 | apply       | Test in an isolated lab for common web flaws and fix them in code                             |
| AIIRP-SEC-P | CO4 | apply       | Harden hosts, cloud access and networks and collect evidence correctly                        |
| AIIRP-SEC-A | CO1 | create      | Design incident response, detection and DevSecOps controls for an organisation                |
| AIIRP-SEC-A | CO2 | evaluate    | Evaluate cloud, container and AI-system architectures against known threats                   |
| AIIRP-SEC-A | CO3 | evaluate    | Relate technical risk to governance frameworks and communicate it in business terms           |

**Units and lesson hours** (lab and assignment time extra)

| Unit  | Level        | Title                                                       | Hours |
| ----- | ------------ | ----------------------------------------------------------- | ----- |
| 1     | Foundation   | Principles, networks and operating systems                  | 3     |
| 2     | Foundation   | Cryptography, authentication and OWASP                      | 3     |
| 3     | Foundation   | Social engineering and law                                  | 2     |
| 4     | Practitioner | SOC, ATT&CK, threat modelling and injection                 | 5     |
| 5     | Practitioner | Access control, vulnerabilities, cloud and network          | 5     |
| 6     | Practitioner | Secure code, incident response and hardening                | 3.75  |
| 7     | Advanced     | Teaming, incident response, malware concepts and containers | 6     |
| 8     | Advanced     | Cloud, supply chain, AI security and detection              | 6     |
| 9     | Advanced     | Zero trust, governance and careers                          | 4.5   |
| Total |              |                                                             | 38.25 |

**Assessment scheme**: per level, module quizzes (8 to 10 questions, 20 attempts), an exit exam (30 questions, 45 minutes, 2 attempts, pass 60 per cent) and a rubric-marked assignment. A common final of 40 questions across the four domains (60 minutes, 1 attempt) and a capstone. Weightage of each part: to be fixed by the Board of Studies.

**References (by title)**

- OWASP Top 10:2025
- OWASP Password Storage Cheat Sheet
- NIST SP 800-63B-4
- NIST SP 800-30 Rev. 1, Guide for Conducting Risk Assessments
- NIST SP 800-61 Rev. 3
- The NIST Cybersecurity Framework
- The Information Technology Act, 2000
- The Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025
- CERT-In Directions of 28 April 2022
