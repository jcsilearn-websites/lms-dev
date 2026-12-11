---

id: sec-f-07
title: Phishing and social engineering
minutes: 60
prerequisites:

- Basic knowledge of email, URLs and DNS records

outcomes:

- Analyse an email's headers and links to judge whether it is phishing
- Compare social engineering techniques and the pressure each one applies
- Design layered controls and a reporting response for a phishing incident

---

## Core explanation

### Phishing

**Phishing** is a deceptive message that tries to make a person reveal secrets, send money, or run something. **Spear phishing** targets a chosen person with researched detail. **Business email compromise** impersonates a manager or supplier to redirect a payment, often with no link or attachment at all. **Smishing** uses SMS, **vishing** voice calls, and **quishing** QR codes. Fake UPI "collect" requests and "your KYC will expire" messages are familiar Indian examples of the same idea.

Read an address from the right of the host part. In `https://portal.example.com.login-check.test/`, the registered name is `login-check.test`; the familiar text on the left is only a subdomain chosen by whoever owns that name. Look for swapped or added characters, and for look-alike letters from other alphabets. Display names are free text, so the name shown may say anything.

Email authentication helps with one part of the problem. **SPF** (RFC 7208) lists which servers may send for the envelope sender domain. **DKIM** (RFC 6376) signs parts of the message with the sending domain's key. **DMARC** (RFC 9989, which replaced RFC 7489 in 2026) ties these to the visible `From` domain (**alignment**) and lets the owner publish a policy: `none`, `quarantine` or `reject`. These checks stop forging of your exact domain. They do not stop a message from a look-alike domain that passes its own checks, or from a genuine account that was taken over.

### Social engineering

**Social engineering** gets people to act against their own interest or the rules. The levers are **authority** ("the principal asked"), **urgency** ("in 30 minutes"), **fear** ("your account will be closed"), **reward** (a scholarship), **trust and helpfulness** and **familiarity**. Techniques include:

- **Pretexting**: an invented role and story, such as a caller "from IT support".
- **Baiting**: an attractive item, such as a found USB drive.
- **Tailgating**: following someone through a secure door.
- **Quid pro quo**: an offer of help in return for access.
- **MFA fatigue**: repeated approval prompts until one is accepted.

A good defence does not depend on everyone spotting every trick. It combines **technical controls** (mail filtering, DMARC, phishing-resistant MFA, limited rights), **process** (verify payment changes by calling a known number; two people for large transfers) and **culture** (reporting is easy, and a person who clicked is thanked for saying so). Training works as one layer, not as the only one.

## Worked example

A staff member at the fictional Nadi Institute receives this message:

```text
From: "Nadi Accounts Office" <accounts@nadi-institute.test>
Reply-To: accounts.nadi@mail-box.example
Subject: URGENT: salary account re-verification today
Authentication-Results: mx.nadi.example;
  spf=pass smtp.mailfrom=nadi-institute.test;
  dkim=pass header.d=nadi-institute.test;
  dmarc=pass header.from=nadi-institute.test

Dear staff, verify before 5 pm or salary will be held:
https://nadi.example.verify-pay.test/login
```

The real college domain is `nadi.example`. Work through the evidence.

1. The checks all pass, but they pass for `nadi-institute.test`, a different domain. Passing proves the sender controls that domain, nothing more.
2. Replies go to an unrelated address.
3. The link's registered name is `verify-pay.test`, with the college name as a subdomain.
4. The message applies urgency and a threat about salary.

The verdict is phishing. The following code shows the idea of checking a link's registered name against an allow list. Real software uses the Public Suffix List to find the registered name; taking the last two labels is a simplification that fails for suffixes such as `.co.in` or `.ac.in`.

```python runnable
from urllib.parse import urlparse

ALLOWED = {"nadi.example"}

def registered(url):
    host = urlparse(url).hostname or ""
    return ".".join(host.split(".")[-2:])

for url in ["https://portal.nadi.example/login",
            "https://nadi.example.verify-pay.test/login",
            "https://nadi.example@verify-pay.test/login"]:
    name = registered(url)
    print(name, "ok" if name in ALLOWED else "SUSPECT")
```

Output:

```text
nadi.example ok
verify-pay.test SUSPECT
verify-pay.test SUSPECT
```

The third address shows another trick: text before `@` is user information, not the host.

**Response if someone entered a password.** Reset it from a clean device through the official site, end active sessions, check for new mail forwarding rules and changed MFA methods, block the address in mail and web filters, search for other recipients, keep the original message with full headers, and record the timeline. If a serious incident has occurred, the organisation also has reporting duties (see the next lesson).

## Common mistakes

- Trusting a padlock. Phishing pages can have valid certificates for their own names.
- Believing a DMARC pass means the message is honest.
- Judging by spelling mistakes alone. Messages can be well written.
- Replying to the message or calling a number it contains to verify it.
- Blaming the person who clicked, which stops others from reporting.
- Forwarding a suspect message as an attachment to friends "as a warning".

## How this is done in industry

Organisations publish SPF, DKIM and DMARC, moving the DMARC policy from `none` to `reject` after studying aggregate reports so that legitimate senders are not lost. A report button in the mail client sends messages to the security team, who pull the same message from all mailboxes. Authorised phishing simulations measure how quickly people report, not only how many click; they need management approval, careful wording and protection of individual results.

A common failure pattern is a finance process that accepts a change of bank details by email alone. One call-back to a number already on file defeats most such attempts. Another is MFA that relies on typed codes for high-value accounts; passkeys remove the code that could be relayed.

## Check yourself

1. In `https://bank.example.account-help.test/x`, who controls the site?
2. A message passes DMARC. What do you know?
3. A caller claiming to be IT support asks for your one-time code. What do you do?
4. Why should reporting after a click be rewarded?

### Answers

1. Whoever registered `account-help.test`; `bank.example` is only a subdomain label.
2. The visible From domain authorised it through aligned SPF or DKIM. The domain itself may be a look-alike or the account compromised.
3. Refuse, end the call, and contact support using a known number. Codes should not be shared with anyone.
4. Early reports shorten the time the attacker has and protect others who received the same message.

## Do this now

Open any recent genuine email in your own mailbox, view the full headers, and find the SPF, DKIM and DMARC results and the Return-Path. You are done when you can say whether the signing domain matches the From domain.

## Practise it

The Security Foundation assignment asks you to analyse a fictional message and write the response. Never send test phishing messages to anyone without written authorisation.

## Further study

- RFC 7208, Sender Policy Framework
- RFC 6376, DomainKeys Identified Mail
- [RFC 9989, DMARC](https://www.rfc-editor.org/rfc/rfc9989.html)
