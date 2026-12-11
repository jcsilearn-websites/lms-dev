# Decisions (Step 18)

1. **Learner groups gated by `learns`, not by permission.** Every member holds the same account permissions, so only participation tells a learner from an administrator. Rejected: a new permission (would have to be granted per person and is not a permission fact).
2. **"My courses (n)" in the sidebar** stays real data from `/me/courses`. It is hidden when the person neither learns nor teaches; for staff it reads "My classes". If the principal of the demo college is a participant in offerings, the list is real and shown; the menu no longer offers the learner pages.
3. **Capabilities from the existing `/me/courses` read** (same query key as the home page, no new request, no change to `/auth/me`). Rejected: extending `/auth/me` (a backend change for something the SPA already has).
4. **Top bar and sidebar are light surfaces.** `on-navy` stays for the sign-in screens and the home hero only; `.hero-band` is a flat navy panel (no gradient).
5. **Status vocabulary** lives in the existing `Badge` (tones neutral, success, warning, danger, new info) so there is one component; a `StatusPill` maps meanings to tone and icon.
6. **Settings link** points to the account page at `/me`.
