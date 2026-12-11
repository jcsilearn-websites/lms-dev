# UI review

Screenshots of every screen for each role against the demo college (`docs/demo-walkthrough.md`), at 1280 px and 360 px,
light and dark.

- `before/`: the interface before this pass. `after/`: the same screens after it.
- File name: `<role>--<screen>--<width>-<theme>.jpg`. Roles: `auth` (signed out), `admin`, `instructor`, `assistant`,
  `learner`, `platform`. Very long pages are cut at 2,200 px.
- `after/capture-report.txt` lists pages that scroll sideways and screens that could not be captured.
- Take them again with `node scripts/ui-review.mjs <before|after>` in `frontend/` (needs PostgreSQL and ffmpeg). It seeds
  the demo college into a fresh `lms_e2e`, so the dev database is not touched.

## Palette pass (2026-12)

The whole portal is in the blue family of the JCS iLearn logo, with one warm yellow-orange accent. Screens before and
after (sign-in, two-step screens, sidebar, each role's home, course, exam, gradebook, dashboards, platform; 1280 px and
360 px, light and dark): `palette/before/` and `palette/after/`. Take a subset with a filter on the file name:
`UI_SCREENS='^auth--' node scripts/ui-review.mjs palette/after` in `frontend/`.

### Where the colours come from

| Use                                         | Colour    | Source                                                          |
| ------------------------------------------- | --------- | --------------------------------------------------------------- |
| Navy: sidebar, top bar, banner, sign-in     | `#0d0d7d` | sampled from the lettering of the logo (darkest pixels #090d70) |
| Royal blue: `PRODUCT_COLOR`, buttons, links | `#1025ac` | sampled from the bright end of the logo's blue gradient         |
| Yellow-orange accent                        | `#f5b000` | the requested value, **not sampled**                            |

The website screenshot named in the request (`frontend/images/jcsilearn-site.png`) is not in the repository, and no logo
file contains any yellow or orange. If the website's accent differs, change `--accent` and `--accent-hover` in
`frontend/src/index.css` (the contrast tests in `test/color.test.ts` read them).

### Rules

- The accent is small: the one main action of a page (`<Button variant="accent">`: sign in, the two-step buttons, "Start",
  "Hand in"), the marker of the current page in the sidebar, the unread badge, the highlighted value of a chart (with a
  diamond or an outline, so colour is never the only sign). Text on it is navy. Never a large area.
- Navy areas carry the class `on-navy`, which redefines the tokens inside them; components need no second set of classes.
- A college colour replaces the royal blue (buttons, links, the college monogram). Navy and the accent stay. A college
  colour that fails AA on a theme is not applied there.

### The sign-in background (login v2, screenshots in `login-v2/`)

A light, airy blue-and-white stage. The picture is an open 3D book (curved page stacks, navy cover, royal-blue spine, yellow-orange ribbon, twelve
unique LMS page designs) rendered OFFLINE by `tools/login-bg/` (three.js, deterministic frame stepping, ffmpeg; README there) into
`frontend/public/brand/login-bg.webm`, `login-bg.mp4`, `login-bg-poster.webp` and `login-bg-poster-sm.webp`. Nothing of the tool is in the frontend bundle.

- The poster is the stage's CSS background from the first paint (phones get the small one; NOT preloaded: a preload in index.html cost every other page ~230 ms of LCP).
- The video (`features/auth/scenery`, lazy after first paint, `frontend/login-video.ts` finds the files at build time; the build fails without a poster)
  plays only on screens at least 1,024 px wide, without reduced motion, reduced data or data saver; muted, looping, inline, paused in a hidden tab.
- It is served from the app's own origin (CSP unchanged). Delete the files and rebuild: the stage keeps its gradient.
- The CSS 3D book of the first version was removed: the rendered one is the better picture and costs the page no JavaScript.

### The logo

Only the ORIGINAL artwork (`brand-source/jcs-ilearn-logo-transparent.png`: dark blue lettering, grey gear and checkmark), optimised in `public/brand/` with the same
pixels and colours (`brand-source/make-brand-assets.py`). No recoloured variant exists. It stands bare on light surfaces; on a dark surface (the navy sidebar, the dark
theme) it sits on a small white rounded plate (`.logo-plate` in `index.css`). Never a CSS filter, tint or invert (E2E `21-brand.spec.ts` checks the file and `filter: none`).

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
3. Audit targets are shortened ids ("user 01a23857"), not names.
4. The learner's sidebar is short; notification settings and My data are in the account menu.
5. Phones: the question numbers of a long exam scroll sideways; the notification preference table is tight; the rich-text
   toolbar of the builders wraps over several rows; the gradebook grid is a scrolling grid.
6. The "My data" erasure explanation is long (the wording is deliberate; counsel should see it before it is shortened).

Fixed in the palette pass: the screens say "course" or "class" where they said "offering" (the usage export's column
headings, the "download my data" CSV column, the API's OpenAPI summaries and the permission descriptions still use the
internal word), and the exam says "offline" as soon as the browser reports it, not only after a save fails.

## Training and certification screens (`irc/`)

Every screen added for the training program, at 1280, 768 and 360 px, light theme (dark is covered by the accessibility checks of the browser
tests). Files: `irc-<learner|trainer|admin>--<screen>--<width>-light.jpg`. Take them again with `UI_ONLY=irc node scripts/ui-review.mjs irc`
in `frontend/`. At the last run no page scrolled sideways and every screen was captured (`irc/capture-report.txt`).

| Who     | Screens                                                                                                                                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| learner | programs, program, achievements, leaderboards, certificates, certificate-check, certificate-not-found, exam-matching / ordering / fill-in / listening / writing / speaking |
| trainer | grading-queue, attempt, batch-analytics, question-import, unlock-rules                                                                                                     |
| admin   | programs, program, batch, skills, rewards, certificates, analytics, spoken-answers, unlock-rules                                                                           |

## Step 18: light shell, profiles, role-based navigation (2026-12-12)

Screens: `polish-v2/after/` (shell, profile menu, admin / instructor / assistant / learner home, courses, members, platform) and
`polish-v2/after2/` (homes after the course covers and the teaching charts). Take them again with
`E2E_SKIP_BUILD=1 UI_SCREENS='home' node scripts/ui-review.mjs polish-v2/after2` in `frontend/`. The reference screens that guided it are in
`docs/ui-reference/`; the decisions, the role matrix and the report are in `docs/ui-polish/`. The platform Home is not in the screenshot
list yet (the script has no screen for it).
