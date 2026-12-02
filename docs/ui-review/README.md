# UI review

Screenshots of every screen for each role against the demo college (`docs/demo-walkthrough.md`), at 1280 px and 360 px,
light and dark.

- `before/`: the interface before this pass. `after/`: the same screens after it.
- File name: `<role>--<screen>--<width>-<theme>.jpg`. Roles: `auth` (signed out), `admin`, `instructor`, `assistant`,
  `learner`, `platform`. Very long pages are cut at 2,200 px.
- `after/capture-report.txt` lists pages that scroll sideways and screens that could not be captured.
- Take them again with `node scripts/ui-review.mjs <before|after>` in `frontend/` (needs PostgreSQL and ffmpeg). It seeds
  the demo college into a fresh `lms_e2e`, so the dev database is not touched.

## What changes on every screen

| Weak before                                                                            | Changed                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System font, flat white boxes, no hierarchy                                            | Plus Jakarta Sans for headings, Inter for everything else (self-hosted, cut to Latin-1 and the weights used), tabular numbers in tables and timers; a token set for colour, radius, shadow and motion                        |
| No product identity: no logo, no favicon                                               | JCS iLearn logo with a dark variant, favicon and app icons made from the gear mark; the accent scale is mixed from one setting (`PRODUCT_COLOR`), a college colour still overrides it                                        |
| A row of up to 13 text links across the top; on a phone a strip that scrolled sideways | A left sidebar grouped under headings with icons, a filled icon and a bar for the current page, a collapsible icon rail (remembered per person), a drawer on phones, breadcrumbs and the bell in a slim top bar, a skip link |
| No icons                                                                               | Phosphor icons, one `Icon` component, only the used ones in the bundle                                                                                                                                                       |
| Buttons, tables, tabs and empty states styled one by one                               | One style each for buttons, fields, checkboxes, file inputs, tables (cards on phones), tabs, badges, dialogs, toasts, skeletons, empty and error states                                                                      |

## Screen by screen

### Signing in (`auth--*`)

| Screen                                                            | Weak before                         | Changed                                                                                                                                                                          |
| ----------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login                                                             | A bare form on white                | Card on a calm backdrop with the college's mark and name, short guidance, show / hide password, validation when a field is left, errors in a marked box, "powered by JCS iLearn" |
| Two-step code and recovery code                                   | Small input, little explanation     | Large centred code input, a hint for each kind of code, confirmation that the password was right                                                                                 |
| Enrolment (email, password, app, recovery codes)                  | Four screens with no sense of place | A three-step indicator, the QR code in a white box on both themes, recovery codes as a readable grid                                                                             |
| Forgot / reset password, invitation, unsubscribe, unknown college | Same bare form                      | Same card, same messages                                                                                                                                                         |

### Home

| Screen          | Weak before                                 | Changed                                                                                                               |
| --------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Learner home    | Lists of equal weight                       | "Continue where you left off" first, courses with progress, latest news, what is coming up, released grades, the week |
| Instructor home | Only the course list                        | Work waiting to be graded, quiz answers to grade, flagged learners, per course links and the next deadline, news      |
| Admin home      | Opened with "You are not in any course yet" | Activity (today, 7, 30 days), what waits for someone (invitations, gradebooks, erasure requests), tools as cards      |

### Learner screens

| Screen                                | Weak before                                                                  | Changed                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Course                                | A long list of blue titles                                                   | An icon per kind of item, a tick on completed ones, a lock on closed ones, clearer module headings |
| Lesson, video                         | Plain                                                                        | New type and cards; the player is unchanged                                                        |
| Quiz start, exam, offline             | Timer and save state blended in                                              | Tabular timer; the exam header stays below the top bar while scrolling                             |
| Result                                | On a phone every option was squeezed beside an empty column                  | The verdict sits above the option on phones                                                        |
| Assignment                            | A dense paragraph about server clocks between the facts and the instructions | Folded under "How your hand-in time is judged"; file inputs styled                                 |
| My grades, notifications, preferences | Flat                                                                         | New cards, badges and checkboxes                                                                   |
| My profile                            | The raw browser identification string; "student" in lower case               | "Chrome on Windows" (the full string in the tooltip); capitalised                                  |
| My data, sign-in security             | Plain                                                                        | New cards, password toggle                                                                         |
| A course you cannot open              | A red box with only "Try again"                                              | Says what that usually means and offers the way home                                               |

### Instructor and assistant screens

| Screen                                                       | Weak before                                       | Changed                                                             |
| ------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------- |
| Content builder, class list                                  | A solid red button on every row                   | Quiet delete / remove buttons; the confirmation keeps the solid one |
| Assignment grading, assessment grading, gradebook, approvals | Tabs in three different styles                    | One tab style that scrolls on a phone                               |
| Rubrics                                                      | A button as long as the rubric's name             | "Archive" (the full name stays for screen readers)                  |
| Dashboards                                                   | Axis days as `11-12`; "offerings" in descriptions | `12 Nov`; "courses"                                                 |
| Flagged learners, class progress, question bank              | Flat                                              | New cards, tables and badges                                        |

### Institution admin screens

| Screen                                                                                                                 | Weak before                                             | Changed                                         |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------- |
| Members                                                                                                                | Seven filters stacked above the first person on a phone | Search stays, the rest fold under "Filters (n)" |
| Audit log                                                                                                              | Only codes such as `auth.login_succeeded`               | The action in words, the code under it          |
| Academic setup, imports, courses, offerings, settings, branding, notification settings, suppressions, erasure requests | Flat tables, unstyled tabs and file input               | Shared table, tab, field and empty-state styles |

### Platform admin screens

| Screen                                                                     | Weak before                                                        | Changed                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Colleges, college details, usage, audit, account erasures, two-step resets | Same top-link navigation as a college, product colour default blue | Own sidebar under "Platform" and "Security and compliance", product logo, product colour |

## What is left, ranked

**P0:** none known.

**P1:** none known.

**P2:**

1. A college has no logo upload (branding is a name and a colour), so a monogram stands where its logo would. Needs a
   backend change.
2. A college colour that fails AA on the dark theme is replaced there by the product colour (existing rule; the settings
   page says so).
3. Some wording still says "offering" (navigation, "Offering dashboard", a few messages the API writes).
4. Audit targets are shortened ids ("user 01a23857"), not names.
5. The learner's sidebar is short; notification settings and My data are in the account menu.
6. Phones: the question numbers of a long exam scroll sideways; the notification preference table is tight; the rich-text
   toolbar of the builders wraps over several rows; the gradebook grid is a scrolling grid.
7. The "My data" erasure explanation is long (the wording is deliberate; counsel should see it before it is shortened).
8. The exam says "offline" when a save fails, not the instant the connection drops.
