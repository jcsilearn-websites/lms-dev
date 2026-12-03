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

### The sign-in background

A book drawn with CSS 3D transforms and inline SVG (`features/auth/scenery/`), a lazy chunk loaded after the first
paint. Only `transform` and `opacity` move; it pauses when the tab is hidden, stands still under reduced motion, and is
small with one turning page on a phone.

### Using a real video instead

1. Put `login-bg.mp4` and / or `login-bg.webm` in `frontend/public/brand/` (both: the browser takes WebM first). Keep it
   short, silent and small (a few MB); it loops.
2. Add a poster, `login-bg-poster.jpg`, `.webp` or `.png`, in the same folder. The build fails without one.
3. Rebuild (`pnpm build`). The files are detected at build time (`frontend/login-video.ts`); nothing else changes.

The video plays only on screens at least 1,024 px wide, without reduced motion, reduced data or data saver; everyone else
gets the CSS book. It is muted, loops, plays inline, pauses in a hidden tab and has a navy veil so the text keeps its
contrast. It is served from the app's own origin, so the content security policy is unchanged. The production web image
and any CDN must serve the new files like the other `/brand/` files. Delete the files and rebuild to go back to the book.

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
