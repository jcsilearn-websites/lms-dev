---

id: sec-p-05
title: "Web application testing: access control and server-side flaws"
minutes: 75
prerequisites:

- "Web application testing: methodology and injection"
- Sessions and authentication basics

outcomes:

- Diagnose insecure direct object references and other access control failures
- Design server-side authorisation checks with deny by default
- Explain how server-side request forgery arises and how to detect and block it
- Configure an isolated practice environment with intentionally vulnerable applications safely

---

## Core explanation

### IDOR, broken authentication and access control

**Authentication** answers who you are. **Authorisation** (access control) answers what you may do. Most serious web flaws in the second group come from the server trusting the client. Broken Access Control is category A01 in the OWASP Top 10:2025.

An **insecure direct object reference (IDOR)** occurs when a request names an object, such as `/invoices/1042`, and the server returns it without checking that the caller may see it. Changing the number shows someone else's data. Using random identifiers makes guessing harder but is not a control: IDs leak through links, logs and screenshots.

Other access control failures:

- **Missing function-level checks**: the admin button is hidden, but the admin endpoint accepts any signed-in user.
- **Mass assignment**: the server copies every field of a request into a record, so a client adds `role: "admin"`.
- **Confused ownership across tenants**: a query filters by record ID but not by organisation.

**Broken authentication** is covered by A07 (Authentication Failures): weak or reused passwords accepted, no rate limit on login, no MFA, session identifiers that do not change at login or survive logout, and reset links that do not expire or can be reused. Fixes: strong password hashing (such as Argon2id), rate limits and lockout, MFA, new session ID at login, server-side session revocation, short single-use reset tokens.

The rule for authorisation: check **on the server, on every request, for this object, deny by default**. Put the check in one shared place and test it.

### SSRF: detection and fix

**Server-side request forgery (SSRF)** happens when an application fetches a URL influenced by a user, and the user makes the server contact something it should not: an internal admin service, or a cloud **metadata endpoint** (`169.254.169.254` on several cloud platforms) that can hand out temporary credentials. In OWASP Top 10:2025, SSRF is mapped inside Broken Access Control (CWE-918).

Features at risk: link previews, "import from URL", webhooks the user configures, document converters that load remote images.

Defences, in layers:

- Prefer an **allow-list** of destinations. Deny-lists are easy to bypass.
- Do not accept a whole URL if a host name or an ID is enough; fix the scheme (https) yourself.
- Resolve the name, reject private, loopback and link-local addresses, and connect to the address you checked, so a changing DNS answer cannot swap it.
- Disable automatic redirects, or re-check every hop.
- Restrict outbound traffic with network rules, and require the token-based metadata service (IMDSv2 on AWS).

**Detection**: outbound connections from web servers to private or metadata addresses; unexpected DNS lookups; requests where a parameter contains a URL pointing inward.

### Intentionally vulnerable training applications

**DVWA**, **OWASP Juice Shop** and **WebGoat** are built to be broken so you can learn safely. Rules for using them:

1. Run in a virtual machine or container on a **host-only** or internal network. Never expose them to the internet or a college LAN.
2. Use throwaway data and no real passwords.
3. Snapshot before you start and restore afterwards.
4. Shut it down when finished.

In a report, describe the missing control rather than only the request that showed it. State which object was read, whose it was, which check was absent and where it belongs on the server. Include a retest step the developers can repeat with two test accounts that you own. Test only applications you have written permission to test, or a training application built for the purpose.

## Worked example

The first block compares a vulnerable and a fixed lookup. The second validates a fetch destination.

```python runnable
invoices = {1041: {"owner": "asha", "total": 900},
            1042: {"owner": "ravi", "total": 4200}}

def get_unsafe(user, invoice_id):
    return invoices.get(invoice_id)

def get_safe(user, invoice_id):
    inv = invoices.get(invoice_id)
    if inv is None or inv["owner"] != user:
        return "404 not found"
    return inv

print(get_unsafe("asha", 1042))
print(get_safe("asha", 1042))
print(get_safe("asha", 1041))
```

Output:

```text
{'owner': 'ravi', 'total': 4200}
404 not found
{'owner': 'asha', 'total': 900}
```

Returning 404 for a foreign object also avoids confirming that it exists. Now the outbound check. Addresses are supplied directly here, because the example makes no network calls.

```python runnable
import ipaddress
from urllib.parse import urlsplit

ALLOWED = {"images.example.com", "cdn.example.com"}

def check(url, resolved_ip):
    parts = urlsplit(url)
    if parts.scheme != "https":
        return "reject: scheme"
    if parts.hostname not in ALLOWED:
        return "reject: host"
    ip = ipaddress.ip_address(resolved_ip)
    # documentation ranges stand in for public addresses in this lab
    blocked = ip.is_loopback or ip.is_link_local or any(
        ip in ipaddress.ip_network(n)
        for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
    return "reject: address" if blocked else "allow"

print(check("https://images.example.com/a.png", "203.0.113.9"))
print(check("http://images.example.com/a.png", "203.0.113.9"))
print(check("https://intranet.test/admin", "203.0.113.9"))
print(check("https://images.example.com/a.png", "169.254.169.254"))
print(check("https://images.example.com/a.png", "10.1.2.3"))
```

Output:

```text
allow
reject: scheme
reject: host
reject: address
reject: address
```

The last two lines show why checking the name is not enough: an allowed name that resolves to an internal address is still refused. A production version must also block other reserved ranges and IPv6 forms; use a maintained library.

## Common mistakes

- Hiding a button and calling it security.
- Checking that the user is logged in but not that the object is theirs.
- Fixing IDOR with random IDs only.
- Validating a URL string, then letting the HTTP client follow a redirect elsewhere.
- Running DVWA on a laptop connected to a shared network with default settings.

## How this is done in industry

Teams centralise authorisation in a policy layer or database row-level security, and write **access control tests** for every route: the owner succeeds, another user fails, an anonymous caller fails. Testers create two accounts per role and try each other's objects. For SSRF, outbound proxies and egress rules limit where application servers can connect, which protects even when a code check is missed.

A common failure pattern: the web user interface enforces permissions, but a newer mobile or reporting API reuses the data layer without them. Another is a one-line "fix" applied to one endpoint while three similar ones stay open. Search for the pattern, not the instance.

## Check yourself

1. Why is a random invoice ID not an access control?
2. Why should an SSRF check apply to the resolved address, not only the host name?
3. Which test catches IDOR early?

### Answers

1. Anyone who obtains the ID can still read the object; the server never asks whether they may.
2. A permitted or attacker-controlled name can resolve to an internal address.
3. A test where user B requests user A's object and expects refusal, run for every route.

## Do this now

Add an `admin` user to the invoice example who may read any invoice but change none. It works when `get_safe("admin", 1042)` returns the invoice while an `update` function refuses the admin.

## Practise it

In your own isolated virtual machine, run OWASP Juice Shop or WebGoat and complete one access control lesson, writing the fix for it. The "Security Lab" secure code review task includes server-side checks. This feeds the Cyber Security Practitioner assignment.

## Further study

- OWASP Top 10:2025, A01 Broken Access Control: [top10.owasp.org](https://top10.owasp.org/2025/A01_2025-Broken_Access_Control/)
- OWASP Server-Side Request Forgery Prevention Cheat Sheet: [cheatsheetseries.owasp.org](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
- OWASP Authorization Cheat Sheet.
