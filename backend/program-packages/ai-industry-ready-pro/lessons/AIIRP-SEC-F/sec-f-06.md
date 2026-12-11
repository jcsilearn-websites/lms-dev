---

id: sec-f-06
title: The OWASP Top 10
minutes: 60
prerequisites:

- Web requests, authentication and basic SQL

outcomes:

- Explain the ten categories of the OWASP Top 10:2025
- Analyse a code or log excerpt and assign it to the right category
- Apply the standard fix for broken access control and injection

---

## Core explanation

### The current OWASP Top 10

The **Open Worldwide Application Security Project** (OWASP) publishes the Top 10, an awareness list of the most important web application security risks. As of December 2026 the current released edition is the **OWASP Top 10:2025**. It is not a complete standard or a checklist that proves an application secure. For verification requirements, OWASP offers the ASVS (Application Security Verification Standard).

| ID  | Category                               | Typical example                   |
| --- | -------------------------------------- | --------------------------------- |
| A01 | Broken Access Control                  | Reading another user's invoice    |
| A02 | Security Misconfiguration              | Default account left on           |
| A03 | Software Supply Chain Failures         | Compromised dependency or build   |
| A04 | Cryptographic Failures                 | Passwords hashed with a fast hash |
| A05 | Injection                              | Input run as SQL or script        |
| A06 | Insecure Design                        | No limit on coupon reuse          |
| A07 | Authentication Failures                | Unlimited password guessing       |
| A08 | Software or Data Integrity Failures    | Unverified update or data         |
| A09 | Security Logging and Alerting Failures | Attack leaves no alert            |
| A10 | Mishandling of Exceptional Conditions  | Error path that fails open        |

Changes from the 2021 edition: Software Supply Chain Failures widens the older "Vulnerable and Outdated Components"; Mishandling of Exceptional Conditions is new; server-side request forgery (SSRF) is now part of Broken Access Control; and Security Misconfiguration moved up to second place.

**A01 Broken Access Control.** The server fails to check that this user may do this to this object. Changing `/invoices/1041` to `/invoices/1042` and seeing another person's invoice is the classic form. Fix: check ownership or permission on the server for every request, deny by default. Hiding a button is not a control. SSRF, where a server is tricked into requesting an internal address, is fixed with allow lists of destinations and network limits.

**A02 Security Misconfiguration.** Debug pages in production, open cloud storage, default passwords, unneeded services. Fix with a hardened, repeatable configuration that is checked automatically.

**A03 Software Supply Chain Failures.** Your application includes other people's code and build tools. Know what you use (a software bill of materials), pin versions, update, and protect the build pipeline.

**A04 Cryptographic Failures.** Data sent in clear, weak algorithms, poor key handling.

**A05 Injection.** Untrusted input becomes part of a command: SQL injection, operating system command injection, cross-site scripting. Fix by keeping data separate from code (parameterised queries) and by encoding output for its context.

**A06 Insecure Design.** The flaw is in the plan, so a perfect implementation is still unsafe. Threat modelling and abuse cases help.

**A07 Authentication Failures.** Weak passwords, no rate limit, bad session handling, no MFA.

**A08 Software or Data Integrity Failures.** Code or data is trusted without verification, for example unsigned updates or unsafe deserialisation of data from a client.

**A09 Security Logging and Alerting Failures.** Important events are not logged, or nobody is alerted.

**A10 Mishandling of Exceptional Conditions.** The program behaves badly when things go wrong: a permission service times out and the code allows the action, or an error page reveals internals. Fail closed and give users a plain message.

## Worked example

A fictional college's marks page has this server code (shown as pseudocode):

```text
GET /marks?student=S1001
user = session.user
rows = db.query("SELECT subject, score FROM marks WHERE student_id = '" + student + "'")
return rows
```

It has two flaws. It never checks that `student` belongs to `user` (A01), and it builds SQL by joining strings (A05). The textbook demonstration of the second is the input `' OR '1'='1`, which turns the condition into one that is always true. The program below shows this on a throwaway in-memory database, then the fix.

```python runnable
import sqlite3

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE marks (student_id TEXT, subject TEXT, score INT)")
db.executemany("INSERT INTO marks VALUES (?,?,?)",
               [("S1001", "DBMS", 78), ("S1002", "DBMS", 91)])

value = "' OR '1'='1"
unsafe = "SELECT student_id, score FROM marks WHERE student_id = '" + value + "'"
print("unsafe:", db.execute(unsafe).fetchall())

safe = "SELECT student_id, score FROM marks WHERE student_id = ?"
print("safe:  ", db.execute(safe, (value,)).fetchall())

def marks_for(session_user, requested):
    if session_user != requested:
        return "403 forbidden"
    return db.execute(safe, (requested,)).fetchall()

print("own:   ", marks_for("S1001", "S1001"))
print("other: ", marks_for("S1001", "S1002"))
```

Output:

```text
unsafe: [('S1001', 78), ('S1002', 91)]
safe:   []
own:    [('S1001', 78)]
other:  403 forbidden
```

The parameterised query treats the whole input as a value, so it matches no student. Parameters do not fix access control: `S1002` is a perfectly well-formed value, so the ownership check is still needed.

Now classify a log line:

```text
10:44:02 GET /invoices/1042 user=u17 status=200 owner=u23
```

User `u17` received an invoice owned by `u23`. That is A01. If no alert fired after hundreds of such requests, that is also an A09 problem.

## Common mistakes

- Treating the list as complete. A risk can matter even when it is not in the top ten.
- Quoting the 2021 numbering. Injection is A05 in 2025.
- Relying on client-side validation or a hidden menu item.
- Trying to block injection by filtering characters instead of using parameters.
- Catching every error and carrying on as if the check had passed.

## How this is done in industry

Teams use the list for developer training and as a shared language in reviews, then verify with ASVS, code review, automated static and dynamic testing, and dependency scanning. Scanners find some injection and configuration problems well but rarely understand who should own an object, so access control needs tests written by people who know the rules: for each endpoint, try it as another user and expect a refusal.

A common failure pattern is a new endpoint added in a hurry that skips the permission check every other endpoint has. A framework rule that refuses to start unless each route declares its permission catches this. Testing for these flaws requires written authorisation; practise only on training applications such as OWASP Juice Shop, WebGoat or DVWA in an isolated lab.

## Check yourself

1. A debug console is reachable on a production server. Which category?
2. A payment service returns an error and the shop marks the order paid. Which category?
3. Why does a parameterised query stop SQL injection?
4. Why is access control hard for scanners?

### Answers

1. A02 Security Misconfiguration.
2. A10 Mishandling of Exceptional Conditions, because the error path fails open.
3. The query structure is sent separately from the values, so input cannot change the structure.
4. They do not know which user should be allowed to see which object; that is a business rule.

## Do this now

Take one page of any small project of yours and list each request it makes. For each, write who may call it and where the server checks that. You are done when every row has an answer or is marked as a gap.

## Practise it

Do the secure code review exercise in the Security Lab and tag each finding with its 2025 category.

## Further study

- [OWASP Top 10:2025](https://top10.owasp.org/2025)
- [Introduction to OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/)
- OWASP Application Security Verification Standard and Cheat Sheet Series
