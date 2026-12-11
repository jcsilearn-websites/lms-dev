---

id: sec-p-03
title: Threat modelling with STRIDE
minutes: 75
prerequisites:

- Security principles and risk vocabulary
- HTTP and database basics

outcomes:

- Design a data-flow diagram with trust boundaries for a small application
- Apply STRIDE to each element and flow to list concrete threats
- Evaluate threats and choose mitigations or documented risk acceptance

---

## Core explanation

### STRIDE

**Threat modelling** is a structured way to ask, before and during building: what are we working on, what can go wrong, what will we do about it, and did we do a good enough job. These four questions are a widely used frame.

**STRIDE** is a prompt list for the second question, first used at Microsoft. Each letter is the opposite of a security property:

| Threat                 | Violates        | Example question                                         |
| ---------------------- | --------------- | -------------------------------------------------------- |
| Spoofing               | Authentication  | Can someone pretend to be this user or service?          |
| Tampering              | Integrity       | Can data be changed in transit or at rest?               |
| Repudiation            | Non-repudiation | Can someone deny an action and we cannot show otherwise? |
| Information disclosure | Confidentiality | Who can read data they should not?                       |
| Denial of service      | Availability    | What can exhaust or break this?                          |
| Elevation of privilege | Authorisation   | Can a user do what only an admin should?                 |

STRIDE is a memory aid, not a risk rating and not exhaustive. Business logic abuse (for example applying one discount coupon many times) can hide between letters, so also ask "how could a legitimate user cheat?".

### Data-flow diagrams

A **data-flow diagram (DFD)** shows how data moves. It has four element types:

- **External entity**: a person or system you do not control (a student's browser, a payment provider).
- **Process**: code that transforms data (the web API, a worker).
- **Data store**: where data rests (a database, object storage).
- **Data flow**: an arrow naming what moves and over which protocol.

On top of these draw **trust boundaries**: lines where the level of trust changes, such as between the internet and your network, or between the application and the database. Threats concentrate where data crosses a boundary, because the receiving side must not trust what arrives.

A common method is **STRIDE per element**. External entities mainly face spoofing and repudiation; processes face all six; data stores face tampering, disclosure, denial of service and sometimes repudiation (if they hold logs); data flows face tampering, disclosure and denial of service. This keeps the exercise bounded.

Keep the diagram small. One level showing the main components and boundaries is more useful than a poster nobody updates.

## Worked example

A fictional college, Meridian Institute of Technology, builds a fee payment feature. Text form of the DFD:

```text
[Student browser] --HTTPS: login, pay request--> ((Fee API))
((Fee API)) --SQL: fee record--> {{Fee DB}}
((Fee API)) --HTTPS: create order--> [Payment provider]
[Payment provider] --HTTPS: payment webhook--> ((Fee API))
((Fee API)) --append--> {{Audit log}}
Boundaries: internet | college cloud network | database subnet
```

Square brackets are external entities, double parentheses processes, double braces stores.

Apply STRIDE to the webhook flow, the most interesting one because the data comes from outside and changes money state.

| STRIDE            | Threat                                     | Mitigation                                                     |
| ----------------- | ------------------------------------------ | -------------------------------------------------------------- |
| Spoofing          | Someone posts a fake "paid" webhook        | Verify the provider's signature on the raw body                |
| Tampering         | Amount altered in the message              | Signature covers body; compare with stored order amount        |
| Repudiation       | Dispute over whether payment arrived       | Log event ID, time, verification result                        |
| Disclosure        | Error replies reveal internals             | Return a bare status code                                      |
| Denial of service | Flood of requests                          | Rate limit before expensive work                               |
| Elevation         | Webhook route changes any student's record | Update only the order that the event names, in a pending state |

Idempotency (safe to repeat) matters too: providers retry, and a replayed valid event must not credit a fee twice. The check below shows the three server-side rules: constant-time signature comparison, amount check and one-time processing.

```python runnable
import hashlib
import hmac

SECRET = b"FAKE-KEY-000"
orders = {"ord-17": {"amount": 4500, "status": "pending"}}
seen = set()

def sign(body: bytes) -> str:
    return hmac.new(SECRET, body, hashlib.sha256).hexdigest()

def webhook(body: bytes, signature: str) -> str:
    if not hmac.compare_digest(sign(body), signature):
        return "401 bad signature"
    event_id, order_id, amount = body.decode().split(",")
    if event_id in seen:
        return "200 duplicate ignored"
    order = orders.get(order_id)
    if order is None or order["amount"] != int(amount):
        return "409 mismatch"
    seen.add(event_id)
    order["status"] = "paid"
    return "200 paid"

good = b"evt-1,ord-17,4500"
print(webhook(good, sign(good)))
print(webhook(good, sign(good)))
print(webhook(b"evt-2,ord-17,1", sign(good)))
low = b"evt-3,ord-17,1"
print(webhook(low, sign(low)))
```

Output:

```text
200 paid
200 duplicate ignored
401 bad signature
409 mismatch
```

Now rate the threats. A simple qualitative method: likelihood (1 to 3) times impact (1 to 3). Fake webhook without signature check: likelihood 3, impact 3, score 9, must fix before release. Verbose error replies: likelihood 2, impact 1, score 2, fix in the backlog. The numbers only order the list; they are not measurements.

Each threat ends in one of four decisions: **mitigate**, **eliminate** (remove the feature or data), **transfer** (for example to a payment provider so card numbers never reach you) or **accept**. Acceptance needs a named owner, a reason and a review date.

## Common mistakes

- Drawing the system as built in a diagram of servers rather than data, so flows and boundaries disappear.
- Writing vague threats ("hacking of the database") that cannot be tested or fixed.
- Listing threats and never turning them into tickets and tests.
- Trusting data because it comes from "our own" service. Internal callers can be compromised.
- Doing the model once at the start and never after the design changes.

## How this is done in industry

Teams run short threat modelling sessions per feature, usually with a developer, a tester and someone with security experience, and store the model next to the code so changes are reviewed together. Useful tools include OWASP Threat Dragon and Microsoft's Threat Modeling Tool, though a whiteboard photo plus a table works. The trade-off is depth against pace: teams spend most effort on features that touch money, identity, personal data or new boundaries.

A common failure pattern is mitigation by assumption: the model says "the gateway authenticates requests", but a new internal route is added that skips the gateway. Good teams convert each mitigation into an automated test, such as "an unauthenticated request to this route is refused".

## Check yourself

1. What is a trust boundary and why do threats cluster there?
2. Which STRIDE category covers a user who denies placing an order?
3. Why verify the signature over the raw request body rather than a re-serialised object?

### Answers

1. A place where trust level changes; the receiving side cannot assume the data is honest or well formed.
2. Repudiation; the control is a trustworthy record of the action and who performed it.
3. Re-serialising can reorder fields or change spacing and numbers, so the bytes differ from what was signed.

## Do this now

Draw a DFD for a "reset my password by email" flow with at least one trust boundary, and write one threat per STRIDE letter. You have succeeded when every threat names a specific flow or element and a mitigation you could test.

## Practise it

Use this method in the Cyber Security Practitioner assignment, which asks for a threat model table. The secure code review task in the "Security Lab" is good practice at spotting where mitigations are missing in code.

## Further study

- OWASP Threat Modeling Cheat Sheet.
- Microsoft Learn: threat modelling and STRIDE documentation.
- OWASP Threat Dragon project documentation.
