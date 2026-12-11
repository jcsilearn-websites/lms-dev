# Viva questions: Cyber Security and Ethical Hacking

## Marking guide

Ask 6 to 8 questions in about 10 minutes, across the levels the student studied, always including one on law or authorisation. Mark each answer 0 to 3.

| Mark | Meaning                                          |
| ---- | ------------------------------------------------ |
| 0    | No answer or wrong                               |
| 1    | Recalls a term or part of the idea               |
| 2    | Correct and complete in own words                |
| 3    | Correct, with an example, a limit or a trade-off |

The model answer shows what a 2 looks like. Do not ask for, or reward, working attack steps. A student who says testing without written permission is acceptable should be corrected and cannot score above 1 on that question.

## Foundation

1. **What is the CIA triad?** Confidentiality, integrity and availability.
2. **Threat, vulnerability and risk?** A source of harm, a weakness, and the likelihood and impact of the harm.
3. **What does DNS do?** Translates names to records such as IP addresses.
4. **What does TLS give?** Encryption, integrity and server authentication for the connection; it does not make the site honest.
5. **401 versus 403?** Not authenticated versus authenticated but not allowed.
6. **Why salt and slow-hash passwords?** To defeat precomputed tables and make guessing costly.
7. **Symmetric versus asymmetric encryption?** One shared key versus a public and private key pair.
8. **What does a digital signature prove?** That the holder of the private key signed this content and it is unchanged.
9. **Name an MFA weakness.** One-time codes can be phished in real time; recovery paths can bypass it.
10. **What must a server do with a JWT?** Verify signature, issuer, audience and expiry with an allowed algorithm.
11. **What is the OWASP Top 10?** An awareness list of major web application risks; the 2025 edition is current as of December 2026.
12. **What do you do with a suspicious e-mail?** Do not click or reply; report it and verify through a known channel.
13. **What is rules of engagement?** Written scope, dates, allowed methods, contacts and stop conditions.
14. **What is responsible disclosure?** Report privately to the owner or CERT-In, allow time to fix, take no extra data.

## Practitioner

15. **What does a SOC analyst do with an alert?** Triage, gather evidence, classify, escalate and record reasoning.
16. **Why normalise time zones in logs?** To order events correctly.
17. **What is MITRE ATT&CK?** A knowledge base of adversary tactics (goals) and techniques (ways).
18. **Name STRIDE.** Spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege.
19. **How is SQL injection fixed?** Parameterised queries, with least-privilege database accounts and validation as support.
20. **How is XSS fixed?** Context-aware output encoding and safe DOM methods; a content security policy as a further layer.
21. **What is IDOR?** Accessing another's object by changing an identifier; fix with a server-side ownership check.
22. **How do you defend against SSRF?** Allow-list destinations, block internal ranges, control redirects and egress.
23. **CVSS versus EPSS?** Severity of a flaw versus estimated probability of exploitation.
24. **What is an SBOM for?** Listing components so affected software can be found quickly.
25. **What is least privilege in cloud IAM?** Only the actions and resources needed, with temporary credentials and no wildcards.
26. **IDS versus IPS?** Detects and alerts versus sits inline and can block.
27. **What is chain of custody?** A record of who held evidence, when and how, with hashes to show it is unchanged.
28. **First steps of Linux hardening?** Patch, remove unused services, key-based SSH, firewall, logging.

## Advanced

29. **Red, blue and purple teams?** Emulate attackers, defend, and work together to improve detection.
30. **Which NIST incident response publication is current?** SP 800-61 Revision 3, April 2025, aligned with CSF 2.0.
31. **Static versus dynamic malware analysis?** Examining without running, versus observing in an isolated sandbox.
32. **Is a Kubernetes Secret encrypted because it is base64?** No; base64 is encoding. Enable encryption at rest and restrict access.
33. **What is shared responsibility?** The provider secures the cloud itself; the customer secures configuration, identities and data, varying by service type.
34. **SAST, DAST and SCA?** Source analysis, testing the running application, and checking dependencies.
35. **What does SLSA address?** The integrity of how artefacts are built, using provenance that must be verified.
36. **Name an AI-specific threat and a control.** Indirect prompt injection; restrict tool permissions and require approval outside the model.
37. **How do you tune a noisy detection?** Narrow the exclusion to the exact benign pattern and retest that the rule still fires.
38. **What is zero trust?** No access from network location alone; verify identity, device and context for each request with least privilege.
39. **ISO 27001 versus SOC 2?** A certifiable management system standard versus an auditor's report on controls.
40. **What are the CERT-In and DPDP positions on incidents?** CERT-In Directions of 2022 require listed incidents within 6 hours; DPDP breach duties are phased, most beginning in May 2027.
