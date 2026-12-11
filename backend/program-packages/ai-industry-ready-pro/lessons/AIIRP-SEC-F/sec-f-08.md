---

id: sec-f-08
title: Ethics, law and responsible disclosure
minutes: 60
prerequisites:

- The earlier lessons of this level

outcomes:

- Apply the main provisions of the IT Act 2000 to described conduct
- Explain the duties under the DPDP Act and the CERT-In directions and their current status
- Design a scope and rules of engagement and a responsible disclosure report

---

## Core explanation

This lesson is an introduction, not legal advice. Check the current official text and ask a lawyer before acting.

### India's IT Act 2000

The **Information Technology Act, 2000** (amended substantially in 2008) is India's main cyber law.

- **Section 43** makes a person who, without permission of the owner or person in charge, accesses a system, downloads data, introduces a computer contaminant or virus, damages or disrupts a system, or alters information (among other listed acts) liable to pay compensation to the affected person. This is civil liability.
- **Section 66** makes it a crime to do any of the section 43 acts dishonestly or fraudulently: imprisonment up to three years, or fine up to five lakh rupees, or both.
- **Section 66C**: identity theft, such as using another person's password or electronic signature: up to three years and fine up to one lakh rupees.
- **Section 66D**: cheating by personation using a computer resource: up to three years and fine up to one lakh rupees.
- **Section 66E**: violating privacy by capturing or sharing images of a person's private area without consent.
- **Section 70B** establishes **CERT-In** as the national agency for cyber incident response.

Note that permission is central. Good intentions do not give permission, and a weak password does not invite you in.

### DPDP Act and CERT-In

The **Digital Personal Data Protection Act, 2023** governs digital personal data. A **Data Principal** is the person the data is about, a **Data Fiduciary** decides why and how it is processed, and a **Data Processor** processes it for a fiduciary. Core ideas are consent or other lawful use, notice, purpose limitation, accuracy, security safeguards, erasure and the rights of access and correction. A **child** is a person under 18, and processing a child's data needs verifiable consent of a parent or guardian, subject to exemptions.

The **DPDP Rules** were notified in November 2025 with phased commencement. Some provisions, including those setting up the Data Protection Board, started at once; consent manager registration after one year; and most duties on fiduciaries, including notice, security safeguards and breach intimation, after **eighteen months, that is in May 2027**. So as of December 2026 most operational duties are not yet in force, though organisations should be preparing. When they apply, a personal data breach must be told to affected people without delay and to the Board without delay, with fuller details within 72 hours (or longer if the Board permits). The Act sets penalties up to 250 crore rupees for failing to keep reasonable security safeguards. The same Act omits section 43A of the IT Act, with effect reported from May 2027.

The **CERT-In Directions of 28 April 2022**, issued under section 70B, are in force. Service providers, intermediaries, data centres, body corporates and Government organisations must:

- report listed incidents, such as unauthorised access, ransomware, phishing and data breaches, **within 6 hours** of noticing them
- keep logs of their ICT systems securely for a rolling **180 days** within India
- synchronise clocks with the NTP servers of NIC or NPL, or sources traceable to them
- name a point of contact

The 6 hour CERT-In clock and the DPDP duties are separate; one incident can trigger both.

### Responsible disclosure, rules of engagement and scoping

Ethical testing needs **written authorisation** from someone with the power to give it. The **scope** lists exactly which hosts, applications and accounts may be tested, and what is excluded. **Rules of engagement** say when, from which addresses, which techniques are forbidden (typically denial of service and social engineering unless agreed), how data is handled, who to call, and when to stop. Third-party services, such as a cloud provider or payment gateway, have their own terms and may need separate permission.

If you find a flaw by chance, stop. Do not explore further or copy data. Report privately through the owner's published channel or `security.txt` file (RFC 9116). CERT-In also runs a vulnerability disclosure and coordination process; its page states that it aims to resolve issues within 120 days of first contacting the vendor. A disclosure policy or bug bounty permits only what it says it permits.

## Worked example

Meera, a student, notices that changing a number in the URL of the fictional `results.example.com` shows another student's marks.

Poor path: she loops through all roll numbers to "prove" the problem and posts screenshots. She has now accessed and copied other people's data without permission, which risks liability under section 43, and has published personal data.

Good path: she notes the one occurrence, changes nothing else, and writes to the published security contact:

```text
To: security@example.com
Subject: Possible access control flaw on results.example.com

What I saw: while viewing my own result, changing the id in the
address showed one other record. I closed the page and did not
save it.
When: 10 Dec 2026, about 11:20 IST, my account id u1042
Steps: sign in, open My Result, change the number after /result/
Impact: students may be able to read each other's marks
I have not shared this with anyone else. Please confirm receipt.
```

The report states facts, the time, the minimum steps and the likely impact, and contains no one else's data. It gives the owner what they need to check logs and fix the flaw. For the owner, this may be a reportable incident, so the 6 hour clock matters if logs show unauthorised access.

A one-page scope for an authorised test would read:

| Item          | Example entry                                         |
| ------------- | ----------------------------------------------------- |
| Authorised by | Registrar, in writing                                 |
| In scope      | staging.results.example.com (192.0.2.15)              |
| Out of scope  | Payment gateway, production, staff mailboxes          |
| Window        | 14 to 18 Dec, 10:00 to 17:00 IST                      |
| Forbidden     | Denial of service, social engineering                 |
| Data          | Test accounts only; delete findings data after report |
| Stop and call | Any real personal data seen                           |

## Common mistakes

- Assuming "I only looked" is lawful.
- Testing the live system because it is easier than asking for a test copy.
- Taking more data than needed as proof.
- Believing the DPDP duties are all already in force, or that they can be ignored until 2027.
- Confusing CERT-In reporting with DPDP breach intimation.
- Publishing details before the owner has had reasonable time to fix.

## How this is done in industry

Companies publish a disclosure policy, sometimes run a bug bounty, and hire testers under contract with a signed scope. Incident response plans name who reports to CERT-In and who talks to affected people, and are rehearsed, since six hours is short. Legal, security and privacy staff work together.

A common failure pattern is a report sent to a general inbox that nobody reads, followed by public disclosure. A monitored security address and a written acknowledgement time prevent this. Another is a tester drifting outside scope onto a shared host; confirming each target against the scope before starting prevents it.

## Check yourself

1. Which section deals with using another person's password dishonestly?
2. Within how long must listed incidents be reported to CERT-In?
3. Are the DPDP breach duties in force in December 2026?
4. What makes a security test authorised?

### Answers

1. Section 66C, identity theft.
2. Within 6 hours of noticing or being told of them.
3. Not yet; most fiduciary duties begin eighteen months after the November 2025 notification, in May 2027.
4. Written permission from someone with authority over the system, with a defined scope and rules.

## Do this now

Write a one-page scope for testing a fictional library application, using the table above. You are done when a stranger could tell, for any host and technique, whether it is allowed.

## Practise it

Read the rules of engagement in the Security Lab before the offline CTF, and keep to them. The Security Foundation assignment includes a disclosure report.

## Further study

- The Information Technology Act, 2000, current consolidated text on India Code
- The Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025
- [CERT-In Directions of 28 April 2022](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)
- [CERT-In vulnerability disclosure and coordination page](https://www.cert-in.org.in/RVDCP.jsp)
