# Route sweep (Step 19)

Automated: `frontend/e2e/specs/31-role-sweep.spec.ts` opens every entry of the Main navigation for an institution admin, a member with no course and a platform admin, each in its own browser context, and fails on any 4xx / 5xx
response (a 403 `ailab_disabled` is a stated state) or on the words "Could not load" / "not available to your account". Manual: an isolated-session pass for instructor and learner of the demo college found no failing page; the instructor
account page 500 and the principal "no access" pages came from the shared cookie (ADR 0040), not from missing access.
