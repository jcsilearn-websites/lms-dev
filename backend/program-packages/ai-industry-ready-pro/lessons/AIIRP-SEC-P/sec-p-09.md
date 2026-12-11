---

id: sec-p-09
title: Secure coding and code review
minutes: 75
prerequisites:

- Programming in Python or another language
- "Web application testing: access control and server-side flaws"

outcomes:

- Apply core secure coding practices to input, secrets, errors and dependencies
- Analyse code to find security defects using a data-flow approach
- Write review comments that state risk, evidence and a fix

---

## Core explanation

### Secure coding

Secure coding means writing software that behaves correctly when input is hostile or the environment fails. A few principles cover most defects:

- **Validate input at the boundary** against an allow-list of type, length, range and format. Reject rather than repair.
- **Keep data apart from code**: parameterised queries, argument lists instead of shell strings, encoded output.
- **Authorise on the server** for every action and object.
- **Fail closed**: if a check errors, deny. The OWASP Top 10:2025 includes Mishandling of Exceptional Conditions (A10) for this reason.
- **Do not invent cryptography**. Use established libraries; store passwords with a slow, salted hash such as Argon2id.
- **Keep secrets out of code**: use a secret manager or environment injection, and rotate on exposure.
- **Log security events** without logging passwords, tokens or personal data.
- **Manage dependencies**: pin versions, scan, and update. Software Supply Chain Failures is A03 in the 2025 list.
- **Give errors that help the user, not the attacker**: a generic message to the client, details in the server log.

Files need particular care: never build a path directly from a user-supplied name. Resolve it and confirm it stays inside the intended directory.

### Security code review

Review is a human reading code for defects that tests and tools miss, especially authorisation and business logic. A productive method:

1. Understand what the change is supposed to do and what data it touches.
2. Identify **sources** (request parameters, files, messages, external APIs).
3. Follow each to **sinks** (database, shell, file system, HTML, outbound request).
4. Check what **validation, encoding or authorisation** stands between them.
5. Look at failure paths, concurrency and logging.

Pair this with tools: **SAST** (static analysis of source), **SCA** (dependency analysis) and **secret scanners**. Tools are fast and noisy; they rarely know that user A must not see user B's invoice.

A good review comment states the problem, why it matters, where, and how to fix it, politely and about the code, not the author. Label severity so the author knows what blocks merging.

Two further areas deserve a deliberate look. **Concurrency**: if code checks a balance and then updates it in a separate step, two parallel requests can both pass the check; use a single conditional update or a lock. **Resource limits**: unbounded uploads, page sizes, regular expressions with heavy backtracking and unlimited retries let one caller exhaust the service. Set limits and timeouts, and treat deserialising untrusted data with formats that can create arbitrary objects (for example Python's `pickle`) as unsafe; use a plain data format such as JSON with a schema.

A useful review comment names the risk, shows the line, suggests a safe alternative and says how to test the fix. Review the places where untrusted data enters first: request handlers, file parsers, database queries and redirects. Then check that authorisation is decided on the server for every object. Automated scanners help to find known patterns, but they do not know which user is allowed to see which record.

## Worked example

A reviewer receives this download handler from a fictional student portal.

```python docs
import os

BASE = "/srv/portal/uploads"

def download(request, db):
    name = request.args["file"]
    path = os.path.join(BASE, name)
    log.info("download by %s token=%s", request.user, request.token)
    try:
        allowed = db.can_read(request.user, name)
    except Exception:
        allowed = True
    if allowed:
        return open(path, "rb").read()
```

Trace the source `name` to the sink `open`. Findings:

| #   | Defect                      | Risk                             | Fix                            |
| --- | --------------------------- | -------------------------------- | ------------------------------ |
| 1   | Path built from user input  | Reads outside the folder         | Resolve and verify containment |
| 2   | Session token logged        | Anyone reading logs can reuse it | Never log tokens               |
| 3   | Error means allowed         | Database outage opens all files  | Fail closed                    |
| 4   | Whole file read into memory | Large files exhaust memory       | Stream                         |
| 5   | No response when denied     | Unclear behaviour                | Return explicit not found      |

The path check, runnable and self-contained:

```python runnable
import posixpath

BASE = "/srv/portal/uploads"

def safe_path(name):
    full = posixpath.normpath(posixpath.join(BASE, name))
    if posixpath.commonpath([BASE, full]) != BASE or full == BASE:
        raise ValueError("outside upload folder")
    return full

for name in ["notes/week1.pdf", "../config/app.yaml", "/etc/hosts", "a/../b.txt"]:
    try:
        print(repr(name), "->", safe_path(name))
    except ValueError as e:
        print(repr(name), "-> rejected:", e)
```

Output:

```text
'notes/week1.pdf' -> /srv/portal/uploads/notes/week1.pdf
'../config/app.yaml' -> rejected: outside upload folder
'/etc/hosts' -> rejected: outside upload folder
'a/../b.txt' -> /srv/portal/uploads/b.txt
```

On a real file system also resolve symbolic links (`os.path.realpath`) before the containment test. An even better design never takes a file name from the client: the client sends a document ID, the server looks up the stored path after authorising.

A review comment:

```text
[blocking] download(): if can_read raises, allowed becomes True.
A database outage would let any signed-in user read any upload.
Please deny on error (return 503), and add a test that makes can_read raise.
```

## Common mistakes

- Validating with a deny-list of bad strings.
- Trusting values from the client such as price, role or user ID.
- Catching all exceptions and continuing.
- Reviewing only the diff, when the problem is the unchanged function it calls.
- Approving because the tests pass; tests often check only the happy path.
- Treating a clean scanner report as proof of safety.

## How this is done in industry

Every change goes through pull request review, with **branch protection** requiring approval and passing checks. Teams keep a short security checklist for risky areas (authentication, payments, file handling) and ask a second reviewer for them. Findings from reviews and incidents turn into lint rules and tests so they do not return. Static analysis is introduced gradually: block only new high-confidence findings, or developers learn to ignore the tool.

A common failure pattern: very large pull requests. Reviewers skim and approve. Small, focused changes get far better scrutiny. A second is AI-generated code accepted without reading: review it exactly like code from a new colleague, checking that libraries exist and that error paths and authorisation are right.

## Check yourself

1. What are a source and a sink?
2. Why should an authorisation error deny rather than allow?
3. Why might a scanner miss an IDOR?

### Answers

1. A source is where untrusted data enters; a sink is where it can cause effect, such as a query or file open.
2. Failing open turns any fault, even one an attacker can provoke, into full access.
3. The tool does not know which user should own which record; that is business logic.

## Do this now

Rewrite the `download` handler using a document ID and a dictionary of owner to path. It works when user B asking for user A's ID gets "not found" and no client-supplied path reaches the file system.

## Practise it

Do the secure code review task in the "Security Lab" and write each finding in the comment format above. The Cyber Security Practitioner assignment asks for a short review of a code sample.

## Further study

- OWASP Code Review Guide.
- OWASP Secure Coding Practices Quick Reference Guide.
- OWASP Top 10:2025: [top10.owasp.org](https://top10.owasp.org/2025/)
