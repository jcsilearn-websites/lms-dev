# Industry Readiness Certification: the screens in one page

The backend is [irc-backend.md](irc-backend.md); the audio recorder is [adr/0031-audio-recorder-and-upload.md](adr/0031-audio-recorder-and-upload.md);
screenshots are in [ui-review/irc/](ui-review/README.md); the demo script is [demo-walkthrough.md](demo-walkthrough.md) (B2).

## Screens

| Who               | Address                                         | What is there                                                                                      |
| ----------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Learner           | `/learn`, `/learn/programs/:id`                 | Programs, progress, locked items with the rule in words, placement test, suggestions, skill scores |
| Learner           | `/learn/achievements`                           | XP, streak (college days, forgiven days), badges                                                   |
| Learner           | `/learn/leaderboards`                           | Batch and program boards, week and all time, own rank, opt-in to show one's name                   |
| Learner           | `/learn/certificates`                           | Certificates, PDF, link to the public check                                                        |
| Anyone            | `/verify/:code`                                 | Public certificate check                                                                           |
| Learner           | the exam page                                   | Matching, ordering, fill-in, listening, writing, speaking; "Pending review"                        |
| Trainer           | `/trainer`, `/trainer/attempts/...`             | Marking queue across courses, rubric marking, recordings                                           |
| Trainer           | `/trainer/batches`                              | Numbers of own batches                                                                             |
| Trainer           | `/trainer/import/:courseId`                     | Bulk question import with a per-row report                                                         |
| Trainer           | `/courses/:courseId/questions`                  | Question editor for every type, with the learner's preview, audio prompts, rubrics                 |
| Administrator     | `/training`, `/training/programs/:id`           | Programs, stages (order, milestone), completion rules, levels, skills, batches, delete a program   |
| Administrator     | `/training/batches/:id`                         | Trainers and learners; issue a certificate                                                         |
| Administrator     | `/training/skills`, `/training/rewards`         | Skills and question tags; XP rules and badges                                                      |
| Administrator     | `/training/certificates`, `/training/analytics` | Certificates: revoke, re-issue; program numbers with a CSV export                                  |
| Administrator     | `/training/audio`                               | How many recordings are held (read only)                                                           |
| Instructor, admin | `/training/unlock/:offeringId`                  | Unlock rules of a class (the class's instructor writes, an administrator reads)                    |
| Staff, admin      | `/offerings/:id/overrides`                      | Open locked content for one learner, with a reason and an optional end                             |

## How it is built

- Three lazy sections (`features/learning`, `features/trainer`, `features/training`), each one route pair in the router and a chunk per page, with a
  `preload` started by the route loader so code and first data arrive together.
- The newer exam inputs are chunks fetched when the paper opens. No new runtime dependency.
- What a page shows follows the permissions of `/auth/me`; the API checks every request.
- Backend changes made for the screens are listed stage by stage in [irc-frontend-progress.md](irc-frontend-progress.md).

## Not built

A certificate design editor; editing the level thresholds of ONE skill inside a program; restoring a deleted program.

## Not verified

Recording in a real Safari (Chromium and Firefox record in the E2E suite; WebKit's test builds on Windows and on the CI's Linux have no `MediaRecorder`); any of these screens on a real phone (they are checked at 360 px in Chromium); screen-reader use by a
person (automated checks only); Cloud Storage uploads of recordings against a real bucket.
