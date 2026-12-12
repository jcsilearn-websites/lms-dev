# ADR 0040: identity-safe sessions across tabs

Status: accepted (Step 19). A session cookie is one per host, so two people signed in in two tabs of one browser share it. The API always answers for the cookie's owner;
the SPA cached `/auth/me` and every screen for the earlier person. **Decision:** every tab checks (focus, visibility, a `BroadcastChannel`, a `storage` event as the fallback) that
`user.id | tenant.id` of a fresh `/auth/me` equals its cache. A mismatch reloads the tab as the new person (a clean slate: TanStack observers of cleared queries would stay detached) and shows a notice;
a 401 goes to the sign-in. Cost: one `/auth/me` per focus, at most one per 2 seconds. Not done: separate cookies per tab (impossible in a browser). The demo advice remains "one browser profile per role".
