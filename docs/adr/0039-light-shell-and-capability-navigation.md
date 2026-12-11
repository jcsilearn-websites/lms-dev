# ADR 0039: The light shell, the profile menu and capability-based navigation

Status: accepted (step 18). Code: `frontend/src/app/` (`AppShell.tsx`, `shell/`, `capabilities.ts`, `RequireLearner.tsx`), `docs/ui-polish/role-matrix.md`.

## Problem

The navy top bar and an overloaded sidebar foot (user, theme, sign-out, product mark) crowded every screen. The menu was
built from permissions, but "learner" is not a permission: a principal (institution administrator) who participates in no
course saw learner entries (achievements, leaderboards, certificates, "My courses") and an instructor saw learner practice.

## Decision

1. **A white top bar** carries the college, the breadcrumbs, the bell and one small profile menu (view profile, settings,
   appearance, sign out). The sidebar keeps navigation, the course list and the current role only. The logo is untouched.
2. **Two capabilities derived from real participation**, not from the account role: `teaches` (instructor or assistant in any
   offering) and `learns` (a learner in one, or a member who neither teaches nor administers). `useCapabilities()` reads the
   existing `/me/courses`; no new endpoint. Learner-only entries are marked `learning` in `shell/nav.ts`; `visibleNav` takes
   `{teaches, learns}`.
3. **A route guard that matches the menu.** `RequireLearner` wraps the learner sections, so typing the address of a hidden page
   goes home instead of showing an empty learner screen. Hiding is cosmetic: the API enforces every permission.
4. **One status vocabulary.** Green = ongoing, healthy, passed; red = paused, overdue, failed; amber = pending; blue =
   completed or published; grey = not started or closed. `Badge` has an `info` tone; `StatusPill` maps a status word to a
   meaning in one table (`shared/ui/status.tsx`). Colours come only from tokens.
5. **Charts** stay hand-written SVG in `ChartFrame` (sentence, "data as of", table view); new: horizontal bars, area, grouped bars and a ring.
6. **Course covers** are drawn in the browser from the course code (`CourseCover`): flat colour and plain shapes, no
   fetch, no storage, hidden from assistive technology because the card says the same in words.

## Consequences

A person who both teaches and learns sees both menus. A new learner-only page needs `learning` in `nav.ts` and the guard in its section. `test/nav-by-kind.test.ts` is the table of who sees what.
