---

id: sec-f-01
title: Security principles, threats and risk
minutes: 60
prerequisites:

- Everyday use of web applications and a command line

outcomes:

- Analyse a failure and identify which parts of the CIA triad it breaks
- Compare common threat actors and attack classes by motive and method
- Apply the terms asset, threat, vulnerability, control and risk to a scenario
- Calculate annualised loss expectancy to justify a control

---

## Core explanation

### The CIA triad

Information security protects three properties of information and the systems that handle it.

- **Confidentiality**: only authorised people and programs can read the data. It is broken when a marks database is read by someone who should not see it.
- **Integrity**: data changes only in authorised ways, and unauthorised change can be detected. It is broken when a fee record is altered from "unpaid" to "paid".
- **Availability**: authorised users can use the system when they need it. It is broken when the exam portal is unreachable at the start of a test.

One incident can break more than one property. Ransomware that encrypts a file server breaks availability, and if the attacker also copied the files first, confidentiality too. Two further properties often appear beside the triad. **Authenticity** means a message or user is really who it claims to be. **Non-repudiation** means a person cannot credibly deny an action later, which usually needs a digital signature and trustworthy logs.

The properties can pull against each other. A very strict lockout rule protects confidentiality but lets anyone who knows your username keep your account locked, which harms availability. Good design states which property matters most for each asset: a public timetable needs integrity and availability, not confidentiality.

### Threat landscape

A **threat actor** is a person or group that can cause harm. Motive shapes behaviour.

| Actor         | Usual motive      | Typical approach                      |
| ------------- | ----------------- | ------------------------------------- |
| Cybercriminal | Money             | Phishing, ransomware, stolen accounts |
| Insider       | Grievance or gain | Misuse of access already held         |
| Hacktivist    | Publicity         | Defacement, denial of service, leaks  |
| State group   | Intelligence      | Patient, targeted intrusion           |
| Opportunist   | Curiosity         | Automated scans for known flaws       |

Not every threat has a hostile actor. A wrong storage permission, a failed disk or a power cut can break the triad without an attacker.

The common attack classes you will meet are: phishing and social engineering, use of stolen or guessed passwords, exploitation of unpatched software, injection into web applications, misconfiguration, compromised third-party packages, malware including ransomware, and denial of service. Most incidents are chains of ordinary weaknesses, so a defender looks for places to break the chain.

### Risk vocabulary

- **Asset**: something of value (student records, a payment service, reputation).
- **Threat**: a possible cause of harm to an asset (a criminal, a flood).
- **Vulnerability**: a weakness a threat can use (an unpatched server, no second factor).
- **Control**: a measure that reduces likelihood or impact. Controls are often grouped as **preventive** (a firewall rule), **detective** (an alert on failed logins) and **corrective** (restoring a backup).
- **Risk**: the combination of how likely a harm is and how bad it would be.
- **Residual risk**: what remains after controls.

You can treat a risk in four ways: **mitigate** it with a control, **transfer** part of it (insurance, a contract), **avoid** it by not doing the activity, or **accept** it, which must be a recorded decision by someone with the authority to make it. NIST SP 800-30 is a widely used guide to carrying out risk assessments.

## Worked example

Nadi Institute, a fictional college, runs an online fee portal. The team estimates that a compromise of the admin account would cost a quarter of the value at stake.

Two quantitative terms are used. **Single loss expectancy** (SLE) is asset value multiplied by the **exposure factor**, the fraction lost in one incident. **Annualised loss expectancy** (ALE) is SLE multiplied by the **annualised rate of occurrence** (ARO), the expected number of incidents per year.

The team assumes: asset value 800,000 rupees, exposure factor 0.25, ARO 0.5 (once in two years). Adding multi-factor sign-in for administrators costs 30,000 rupees a year and is expected to lower ARO to 0.1.

```python runnable
asset_value = 800_000
exposure_factor = 0.25
aro_before, aro_after = 0.5, 0.1
control_cost = 30_000

sle = asset_value * exposure_factor
ale_before = sle * aro_before
ale_after = sle * aro_after
net_benefit = ale_before - ale_after - control_cost
print(f"SLE        : {sle:,.0f}")
print(f"ALE before : {ale_before:,.0f}")
print(f"ALE after  : {ale_after:,.0f}")
print(f"Net benefit: {net_benefit:,.0f}")
```

Output:

```text
SLE        : 200,000
ALE before : 100,000
ALE after  : 20,000
Net benefit: 50,000
```

The control is worth buying on these figures. Remember that ARO and exposure factor are estimates. Try ARO after = 0.35: the ALE becomes 70,000 and the net benefit becomes zero. When a decision flips with a small change in a guess, say so in your report.

Many teams use a qualitative matrix as well: score likelihood and impact from 1 to 5 and multiply. It is quick and good for ordering a list, but the product is an ordinal score, not money. A score of 20 is not "twice as risky" as 10.

## Common mistakes

- Calling every weakness a risk. A weakness with no plausible threat or no valuable asset behind it carries little risk.
- Thinking only about confidentiality. Many serious failures are integrity or availability failures.
- Treating a tool as a control. A log server nobody reads is not a detective control.
- Accepting risk silently. If nobody signed for it, it was ignored, not accepted.
- Presenting estimates as measurements.

## How this is done in industry

Organisations keep a **risk register**: each row names the asset, threat, vulnerability, current controls, likelihood, impact, owner, treatment and review date. Security teams propose treatments, but the business owner of the asset usually accepts the residual risk, because that owner carries the consequences. Frameworks such as ISO/IEC 27001 and the NIST Cybersecurity Framework give a structure for deciding which controls to have and how to review them.

A common failure pattern is the register that is filled once for an audit and never updated. New services appear, nobody adds them, and the first time anyone considers their risk is during an incident. Teams avoid this by tying the review to change: a new system cannot go live without a row and an owner. Defence in depth is the other habit. No single control is assumed to work, so a stolen password should still meet a second factor, limited permissions and an alert.

## Check yourself

1. An attacker changes the delivery address on orders without reading any other data. Which property is broken?
2. "The web server has not been patched for six months." Is this a threat, a vulnerability or a risk?
3. With SLE 50,000 and ARO 2, what is the ALE?
4. Give one preventive and one detective control against password guessing.

### Answers

1. Integrity, because data was changed without authorisation.
2. A vulnerability. It becomes part of a risk when you add a threat that could use it, an asset and the likely harm.
3. 100,000 per year: SLE multiplied by the expected incidents per year.
4. Preventive: rate limiting or a second factor. Detective: an alert on many failed logins from one source. The first stops or slows the act, the second tells you it is happening.

## Do this now

Pick a system you use, such as a hostel mess payment app (imagine a fictional one). Write three rows of a risk register: asset, threat, vulnerability, CIA property, one control. You are done when each row names a different CIA property and each control clearly addresses the stated vulnerability.

## Practise it

Open the Security Lab and read the introduction to its rules before starting. The Security Foundation assignment asks you to apply this vocabulary to a given scenario.

## Further study

- [NIST SP 800-30 Rev. 1, Guide for Conducting Risk Assessments](https://csrc.nist.gov/pubs/sp/800/30/r1/final)
- ISO/IEC 27001, Information security management systems (the requirements standard)
- The NIST Cybersecurity Framework
