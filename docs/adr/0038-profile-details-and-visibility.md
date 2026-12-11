# ADR 0038: Member profile details and who may see them

Status: accepted (step 18). Migration 0106. Code: `backend/src/modules/profiles/` (`profiles.visibility.ts`), `frontend/src/features/me/`.

## Problem

A profile held only what a college sets (register number, batch, section, department, phone). A teacher could not see who a
learner is beyond a name, and a member had nowhere to say anything about themselves.

## Decision

1. **Two kinds of field, two owners.** Identity (name, college e-mail, register number or employee id, department, programme,
   batch, section, designation) is set by the college and is read-only for the member. Details (current year, personal e-mail,
   links, skills, career goal, qualification, specialisation, experience, office, office hours, research interests, ORCID, a short
   "about") are the member's own, all optional, in one table `member_profile_details` (one row per membership, row-level
   security enabled and forced, `ON DELETE RESTRICT`). The phone stays on the identity profile and the member may edit it.
2. **No sensitive categories.** There is no field for religion, caste, health, politics, finances, government identifiers,
   biometrics or date of birth, and no free-form key-value store that could grow into one.
3. **Who sees what.** A member sees all of their own. An institution administrator reads any member's card
   (`profile.manage`). An instructor or assistant reads the card of an active LEARNER of a class they teach
   (`profile.read_participant`, granted by participation, checked in the same statement as the work, so a stranger gets a
   404 and an unrelated person in the college gets `participant_not_found`). Another learner never sees a card.
4. **The member can withdraw the personal contact details.** `visible_to_staff` (default on) governs the phone and the
   personal e-mail only; with it off, staff see the rest of the card and a plain notice. The rule is a pure function
   (`redactFor`) applied in the service, tested by itself.
5. **Reading a card is audited** (`profile.viewed`, not when someone reads their own). A save is audited with the field
   NAMES only, never the values.
6. **Completeness** is computed on read (required fields per profile type, then the optional ones) and names the missing
   required fields; it is never a score used for ranking.
7. **Privacy duties.** The details are in the data export (`profile-details.csv`) and removed by `privacy_erase_core` (step
   16 of it, with the self-check of the function's settings). Links are `https` only and shown with `rel="noopener noreferrer nofollow"`.
8. **The display name is not editable here.** The name in the college record is the college's; the only writer of a different
   display is the erasure override. A member who needs a correction asks an administrator (the screen says so).

## Consequences

Staff gain a profile dialog in the class list and the members list. The postgres regex engine caps a repetition count at
255, so the link check is `{4,250}` (found by the first test; a count above 255 fails only when a row is written).
