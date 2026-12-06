# ADR 0027: the common sign-in page

Status: built (one run). Builds on ADR 0026 (two-step sign-in) and the host rules of step 2.

## Context

A college has its own address and sign-in page (`<slug>.<domain>`); that stays. People who do not know or cannot remember that address need one place to
start: the **main address** (development `http://localhost:5173`; production the apex of `APP_BASE_DOMAIN`). They sign in there with email and password (and
the two-step code if they have one) and are taken to their college. Cookies are host-only and sessions belong to one host, so a sign-in on the main
address cannot simply be "continued" on a college: the college host has to create its own session from proof that the person finished signing in.

## Decisions

### Hosts

- `COMMON_LOGIN_HOSTS` (comma-separated host names; development default `localhost,127.0.0.1`, production none: the page is off until set; Terraform sets it to the
  apex, the web image is built with the same value in `VITE_COMMON_LOGIN_HOSTS`). `parseHost` has a fourth kind, `common`: no tenant, **no session lookup ever** (a cookie on this
  host is not read), college routes answer 404 there and the common routes answer 404 on every other host. The admin host stays separate and is refused in the list at start-up.
- "We could not find this college" is shown only for an unknown college subdomain and links to the common sign-in.

### Sign-in on the common host

1. `POST /auth/common/login {email, password}`: the SAME password verification as the college sign-in (shared helper: dummy hash for unknown emails, the same lockout,
   `signInFailed`, the busy queue answers 503 and is retried by the page, the same per-address / per-email limits). **A platform administrator is refused with the generic
   401** and the attempt is audited as such. No session is created. The answer is `200 {step:'select', colleges}` (no second step needed), or `202 {step:'totp'}` + a challenge cookie
   (5 minutes, SameSite=Strict, purpose `common_verify`) for an enrolled person, or `202 {step:'enrol_email'}` for an institution administrator under enforcement who has not enrolled
   (the emailed enrolment link then leads to their college's own enrolment page).
2. `POST /auth/common/mfa/verify`: TOTP or recovery code with the SAME counters and locks as everywhere (`lms.mfa_totp_charge`, `lms.mfa_recovery_consume`: charged and audited before checked).
   Success issues a **ticket** (`auth_common_tickets`: a 256-bit token, only its SHA-256 stored, 10 minutes, one use) with `mfa_verified_at`, and sets it as the `cl` cookie (SameSite=Strict).
3. A person with no second factor and no need of one gets the ticket straight from the password step. A challenge of the common host cannot be used on a college host and the other way round.
4. `GET /auth/common/colleges` (ticket): the colleges listed ONLY now. `POST /auth/common/choose {tenantId}` uses up the ticket and returns the redirect.

### Which memberships count (decided for the owner)

Only **active** memberships in **active** colleges are listed and can be entered. `pending` (the invite is not accepted), `suspended`, `removed` and a suspended college are not
listed; a person with none sees "you are not an active member of any college yet" after authentication, which reveals nothing they could not know. Nothing about colleges is
ever sent before the password AND the second step. A wrong password, an unknown email and a platform administrator all give the same 401.

### Handoff

`common_choose` locks the ticket, re-checks the membership and the MFA gate, uses the ticket up, inserts a **handoff code** (`auth_handoff_codes`: 256-bit code and a 256-bit nonce,
both stored only as SHA-256, bound to user, tenant and nonce, valid **60 seconds**, one use) and writes its audit row (`auth.handoff_issued`) in the SAME statement.
The redirect is `<scheme>://<slug>.<APP_BASE_DOMAIN>[:port]/auth/handoff?code=<code>#n=<nonce>`, built from the college's registered slug by `buildOrigin`, never from input.
The nonce is in the fragment: it never goes to any server in a request line, and a code intercepted in a log or by a proxy is useless without it.
The college host's page removes the code from the address bar at once and calls `POST /auth/handoff/exchange {code, nonce}`, which is ONE definer call (`auth_handoff_exchange`)
that locks the credentials row (`FOR NO KEY UPDATE`, same order as every other path) then the code row `FOR UPDATE`, and refuses (always the same `401 handoff_invalid`) when the code
is used, expired, for another tenant than the Host, has another nonce, the membership is no longer active, the college is suspended, the account is locked, erased or reset, or an
administrator's code was not issued after a second step. It then creates the session through `session_insert` carrying the `mfa_verified_at` of the ticket, and audits
`auth.handoff_exchanged` and `auth.login_succeeded`. Two exchanges at once: exactly one session (held-lock test).

### Rate limits and budgets

The routes sit in `rate-limit-tiers.txt`: login = the sign-in tier, verify = the code tier, the three others the sign-in per-address tier. Budgets: login 3, list 1, choose 1, exchange 2 (refused too).

### Retention

Tickets and handoff codes are deleted a day after they expired by the existing `auth.purge_tokens` job (`auth_purge_mfa_challenges`). No code, nonce, ticket or session token is in a log
(`log-hygiene.test.ts`), an audit row, or the data export (`privacy.export.test.ts`).

## Consequences

- No session ever exists on the common host; cookies stay host-only; CSP is unchanged (`form-action 'self'`: the page navigates with `location.assign`, never submits a form across origins).
- Forgot-password is not offered on the common page (the reset link is college-bound): the page tells the person to use their college's page. A later step could add a common reset.
- Anyone who can read the fragment of the redirect within 60 seconds AND the code could exchange it: the same exposure as the address bar of the person's own browser.
- Tests: `test/common-login.test.ts` (29), `query-budget`, `log-hygiene`, `privacy.export`, authz matrix, tenant fuzz, `frontend/test/common-login.test.tsx`, E2E `22-common-login.spec.ts`.
