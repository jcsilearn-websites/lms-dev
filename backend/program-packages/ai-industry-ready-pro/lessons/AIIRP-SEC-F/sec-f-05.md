---

id: sec-f-05
title: Authentication and sessions
minutes: 60
prerequisites:

- HTTP requests, cookies and hashing

outcomes:

- Compare authentication factors and the phishing resistance of MFA methods
- Explain the OAuth authorisation code flow with PKCE and what OpenID Connect adds
- Analyse session and JWT handling and correct common pitfalls

---

## Core explanation

### MFA

**Authentication** establishes who you are. **Authorisation** decides what you may do. **Factors** are something you know (password), something you have (phone, security key) and something you are (fingerprint). **Multi-factor authentication** (MFA) needs two different kinds, so two passwords are not MFA.

NIST SP 800-63B-4 (published 2025) asks for passwords of at least 15 characters when used alone and at least 8 when part of MFA, forbids composition rules and forced periodic changes without evidence of compromise, and requires checking new passwords against a blocklist of common or breached values. Rate limiting is needed against guessing.

Methods differ in strength. SMS codes can be diverted by SIM swapping. **TOTP** apps compute a short code from a shared secret and the time (RFC 6238). Push approvals can be abused by sending many prompts until a tired user accepts; number matching reduces this. None of these is **phishing resistant**, because a fake site can ask for the code and relay it at once. **Passkeys and security keys** (FIDO2/WebAuthn) sign a challenge bound to the real site's origin, so a look-alike domain gets nothing usable. Recovery paths matter too: a weak reset flow undoes strong MFA.

### OAuth and OpenID Connect basics

**OAuth 2.0** is for **delegated authorisation**: you let an application act on your behalf without giving it your password. The roles are the **resource owner** (you), the **client** (the app), the **authorisation server** and the **resource server** (the API).

The recommended flow is the **authorisation code flow with PKCE** (RFC 7636):

1. The client creates a random `code_verifier` and sends its hash, the `code_challenge`, with the redirect to the authorisation server.
2. You sign in there and consent.
3. The browser returns to the client's registered `redirect_uri` with a short-lived code and the `state` value.
4. The client exchanges the code plus the `code_verifier` for tokens.

PKCE means a stolen code is useless without the verifier. The security best current practice (RFC 9700) requires servers to support PKCE, expects exact redirect URI matching, and moves away from the older implicit flow.

An **access token** says what the client may do; it is not a statement of who signed in. **OpenID Connect** (OIDC) adds authentication on top of OAuth: the **ID token**, a signed JWT about the user. The client must check its issuer (`iss`), audience (`aud`), expiry (`exp`), signature and, when sent, `nonce`.

### Sessions and JWT pitfalls

After sign-in, a server usually issues a **session identifier** in a cookie: long, random, and meaningless by itself. Set `HttpOnly` (scripts cannot read it), `Secure` (HTTPS only) and `SameSite` (limits cross-site sending). Issue a new identifier after login to stop **session fixation**, expire idle and old sessions, and end them at logout and password change. Cookie-based apps also need **CSRF** defences, such as an anti-forgery token or origin checks.

A **JWT** is `header.payload.signature`, with the first two base64url encoded. Encoded is not encrypted: anyone holding it can read the payload. Known pitfalls, addressed in RFC 8725:

- accepting `alg: none` or letting the token choose the algorithm
- mixing up public key and HMAC algorithms
- weak HMAC secrets
- not checking `exp`, `iss` or `aud`
- long-lived tokens that cannot be revoked
- storing tokens where injected script can read them, such as `localStorage`

## Worked example

Part 1, TOTP. This computes the code from the published RFC 6238 test secret at time 59 seconds.

```python runnable
import hmac, hashlib, struct

def totp(secret, t, step=30, digits=8):
    counter = struct.pack(">Q", t // step)
    mac = hmac.new(secret, counter, hashlib.sha1).digest()
    offset = mac[-1] & 0x0F
    number = struct.unpack(">I", mac[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**digits).zfill(digits)

print(totp(b"12345678901234567890", 59))
```

Output:

```text
94287082
```

Part 2, a token check for a fictional API. The verifier fixes the algorithm itself and checks audience and expiry.

```python runnable
import base64, hashlib, hmac, json

KEY = b"FAKE-KEY-000-only-for-this-lesson-0000"
enc = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
dec = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))

def sign(claims):
    head = enc(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = enc(json.dumps(claims).encode())
    mac = hmac.new(KEY, f"{head}.{body}".encode(), hashlib.sha256).digest()
    return f"{head}.{body}.{enc(mac)}"

def verify(token, now):
    head, body, sig = token.split(".")
    if json.loads(dec(head)).get("alg") != "HS256":
        return "reject: algorithm"
    mac = hmac.new(KEY, f"{head}.{body}".encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(enc(mac), sig):
        return "reject: signature"
    claims = json.loads(dec(body))
    if claims.get("aud") != "fees-api":
        return "reject: audience"
    if claims.get("exp", 0) <= now:
        return "reject: expired"
    return "accept " + claims["sub"]

good = sign({"sub": "u42", "aud": "fees-api", "exp": 2000})
print(verify(good, 1000))
print(verify(good, 3000))
print(verify(sign({"sub": "u42", "aud": "library-api", "exp": 2000}), 1000))
head, body, sig = good.split(".")
forged = enc(json.dumps({"sub": "admin", "aud": "fees-api", "exp": 2000}).encode())
print(verify(f"{head}.{forged}.{sig}", 1000))
```

Output:

```text
accept u42
reject: expired
reject: audience
reject: signature
```

Production code should use a maintained library; the point is to see which checks it must perform.

## Common mistakes

- Treating an OAuth access token as proof of identity.
- Decoding a JWT and trusting it without verifying.
- Putting secrets or personal data in a token payload.
- Keeping the same session identifier before and after login.
- Returning "no such user" on login, which lets people list accounts.
- Offering strong MFA with an email-only reset that skips it.

## How this is done in industry

Most teams do not build sign-in from scratch. They use an identity provider and standard libraries, set short access token lifetimes with rotating refresh tokens, and log sign-ins and factor changes. The trade-off with self-contained tokens is speed against revocation: a server session can be ended at once, while a JWT stays valid until it expires unless the service keeps a deny list.

A common failure pattern is a wildcard or loosely matched redirect URI that lets a code be sent to the wrong place. Another is help desk staff resetting MFA after a convincing phone call. Written identity checks and a delay with notification reduce that.

## Check yourself

1. Is a password plus a security question MFA?
2. What does PKCE stop?
3. Which token tells a client who the user is?
4. Why does `HttpOnly` help, and what does it not stop?

### Answers

1. No, both are things you know.
2. Use of an intercepted authorisation code by someone who does not have the code verifier.
3. The OIDC ID token, after validation. The access token is meant for the API.
4. Script cannot read the cookie, so it is harder to steal. Injected script can still send requests from the page, so cross-site scripting must still be fixed.

## Do this now

Sign in to a test site you own or a lab application and inspect its session cookie in developer tools. You are done when you have recorded the three flags and checked whether the identifier changes after sign-in.

## Practise it

Look for authentication and session mistakes in the secure code review exercise of the Security Lab.

## Further study

- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html)
- [RFC 8725, JSON Web Token Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725.html)
- RFC 9700, Best Current Practice for OAuth 2.0 Security
- [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
