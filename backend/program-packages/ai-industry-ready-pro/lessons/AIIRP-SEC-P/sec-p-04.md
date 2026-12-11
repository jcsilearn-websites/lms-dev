---

id: sec-p-04
title: "Web application testing: methodology and injection"
minutes: 75
prerequisites:

- HTTP basics
- SQL and a little HTML

outcomes:

- Design a scoped, authorised web testing plan for an isolated lab
- Explain how injection and cross-site scripting arise from mixing data with code
- Apply parameterised queries and context-aware output encoding as fixes
- Diagnose injection and XSS indicators in code, logs and responses

---

## Core explanation

### A web testing methodology in an isolated lab

> **Warning:** Test only systems you own or have **written authorisation** to test, with an agreed scope and time window. Testing without permission can be an offence under the IT Act 2000.

An **isolated lab** is a setup where mistakes cannot reach anyone else: an intentionally vulnerable application such as DVWA, OWASP Juice Shop or WebGoat running in a virtual machine on a host-only network, with no route to production or the internet, and with a snapshot you can restore.

Testing follows a repeatable method, not random poking. The OWASP Web Security Testing Guide (WSTG, stable version 4.2 as of December 2026) is the usual reference. A practical outline:

1. **Scope and rules**: target addresses, allowed hours, forbidden actions (no denial of service, no real data), contacts.
2. **Map**: list pages, parameters, API routes, roles and the data each handles.
3. **Test by category**: authentication, session handling, authorisation, input handling, configuration, business logic.
4. **Confirm** each finding with the smallest harmless evidence that proves it.
5. **Report**: title, location, evidence, impact, severity, fix, and how to retest.
6. **Retest** after the fix.

The report is the product. A finding a developer cannot reproduce or understand will not be fixed.

### Injection and XSS: detection and fix

**Injection** happens when untrusted data is joined into text that an interpreter then parses as code. The interpreter may be SQL, a shell, LDAP or an HTML parser. The cure is always the same idea: keep data and code separate.

The textbook SQL case: a login query is built by string concatenation, and an input such as `' OR '1'='1` closes the quoted value and adds a condition that is always true. The fix is a **parameterised query**: the statement is sent with placeholders and the values travel separately, so the database never parses them as SQL. Table or column names cannot be parameters; choose them from a fixed allow-list in code. An ORM helps but does not remove the risk if you write raw SQL with string formatting.

For operating system commands, avoid the shell: call the library function directly, or pass arguments as a list without a shell.

**Cross-site scripting (XSS)** is injection into a web page: attacker-supplied text is interpreted as script in another user's browser, which can act with that user's session. Three shapes:

| Type      | Where the payload lives                                    |
| --------- | ---------------------------------------------------------- |
| Reflected | In the request, echoed in the immediate response           |
| Stored    | Saved on the server and shown to others later              |
| DOM based | Handled by client-side script that writes it into the page |

Fixes, in order of importance:

- **Context-aware output encoding**: encode for the place the data goes (HTML text, attribute, URL, JavaScript). Modern frameworks such as React escape text by default; avoid escape hatches that insert raw HTML.
- Use safe DOM methods such as `textContent`, not `innerHTML`.
- Sanitise with a maintained library if users must submit HTML.
- Add a **Content Security Policy** (CSP) and `HttpOnly` session cookies as defence in depth. They reduce impact; they do not replace encoding.

Input validation (type, length, allowed characters) is useful, but it is not the main defence, since legitimate names contain apostrophes.

**Detection**: in code review, look for string formatting that builds queries or HTML. In logs, look for quotes, SQL keywords or markup in parameters, and spikes of database syntax errors or 500 responses. In tests, a harmless marker string that comes back unencoded shows a reflection to investigate. Static analysis tools find many patterns, with false positives.

## Worked example

This runnable example uses an in-memory SQLite database to show the same lookup unsafe and safe, then shows output encoding.

```python runnable
import html
import sqlite3

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE users(name TEXT, role TEXT)")
db.executemany("INSERT INTO users VALUES(?, ?)",
               [("asha", "student"), ("vikram", "admin")])

def unsafe(name):
    sql = f"SELECT name FROM users WHERE name = '{name}'"
    return db.execute(sql).fetchall()

def safe(name):
    sql = "SELECT name FROM users WHERE name = ?"
    return db.execute(sql, (name,)).fetchall()

textbook = "x' OR '1'='1"
print("unsafe:", unsafe(textbook))
print("safe:  ", safe(textbook))
print("encoded:", html.escape('<b>"Hi" & bye</b>'))
```

Output:

```text
unsafe: [('asha',), ('vikram',)]
safe:   []
encoded: &lt;b&gt;&quot;Hi&quot; &amp; bye&lt;/b&gt;
```

The unsafe version returned every row because the input changed the query's logic. The safe version looked for a user literally named `x' OR '1'='1` and found none.

A finding written for a developer:

```text
Title: SQL injection in user lookup (lab application)
Location: GET /users?name=  (function unsafe)
Evidence: a quoted always-true condition returns all rows instead of none
Impact: disclosure of every user record; severity high
Fix: parameterised query; review other string-built SQL
Retest: same input returns an empty list
```

## Common mistakes

- Blocking certain characters or words. Filters are bypassed and break real names.
- Encoding on input and storing encoded text, which breaks in other contexts. Encode at output.
- Assuming an ORM or a framework makes injection impossible.
- Relying on CSP alone while leaving `innerHTML` in place.
- Testing on a shared or live system "just to check".

## How this is done in industry

Secure teams combine several layers: framework defaults that escape, code review rules that flag raw queries, static analysis in the pipeline, dynamic scanners against a staging copy, and periodic authorised penetration tests. Some use a web application firewall, which can slow an attack while the code is fixed, but is not the fix.

A common failure pattern: the main application is well protected, but a small internal admin report or an export script builds SQL by hand because "only staff use it". Staff accounts get phished, and the weakest query decides the outcome. Review every code path that reaches the database.

## Check yourself

1. Why does a parameterised query stop injection?
2. Why is `HttpOnly` not a fix for XSS?
3. A search page must show what the user typed. What do you do?

### Answers

1. The statement structure is fixed before the values are bound, so values are never parsed as SQL.
2. It stops scripts reading the cookie, but injected script can still send requests as the user. The page still needs encoding.
3. Output encode for the HTML context (or insert with `textContent`), so the text is shown and never executed.

## Do this now

Add a third function that allows sorting by `name` or `role` using an allow-list, and make it raise an error for anything else. It works when `role` sorts and `name; x` raises.

## Practise it

Use the "Security Lab" secure code review task to find unsafe query construction, then try the offline CTF. For hands-on web testing, run Juice Shop or WebGoat in your own isolated virtual machine. The Cyber Security Practitioner assignment asks for a finding written in the format above.

## Further study

- OWASP Web Security Testing Guide: [owasp.org](https://owasp.org/www-project-web-security-testing-guide/)
- OWASP SQL Injection Prevention Cheat Sheet.
- OWASP Cross Site Scripting Prevention Cheat Sheet.
