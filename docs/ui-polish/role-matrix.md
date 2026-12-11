# Role matrix (Step 18)

Permissions stay the source of truth. Two derived capabilities (from course participation, `app/capabilities.ts`) decide which
parts of the menu make sense: `teaches` (instructor or assistant somewhere) and `learns` (learner somewhere). A person can hold both.
There is no principal, HOD, faculty or student ROLE; these are kinds of use.

| Kind                                 | Purpose                           | Menu included                                                                                                                                                                                         | Excluded, and why                                                                                                                                       |
| ------------------------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learner (`learns`)                   | Study, hand in, track progress    | Home, My programs, Achievements, Leaderboards, My certificates, AI Skills Lab (practice), My career path; sidebar "My courses (n)"                                                                    | Everything staff or admin: no permission, nothing to do                                                                                                 |
| Teaching staff (`teaches`, member)   | Teach, grade, watch their classes | Home, Teaching dashboard, Grading queue, Batch analytics; sidebar "My classes (n)"                                                                                                                    | Learner groups and practice lab (unless they also learn); college admin groups (no permission)                                                          |
| Institution admin (no participation) | Run the college                   | Home (institution dashboard), Courses, Classes, Training (programs, curriculum, skills, XP, certificates, analytics), People, Grades and insight, College settings, AI lab summary, Manage the AI lab | Learner groups, practice lab, "My courses": an administrator who only administers has no learning of their own. An admin who also learns gets those too |
| Platform admin (admin host)          | Run the platform                  | Colleges, Usage, Account erasures, Two-step sign-in resets, Audit log                                                                                                                                 | Every tenant entry                                                                                                                                      |

Route guards: `/learn/*` (except the public certificate check) and the practice pages under `/ailab/*` redirect a person without
`learns` to Home (`app/RequireLearner.tsx`). Staff pages under `/ailab/manage*` stay open to whoever the API admits.

Tests: `frontend/test/nav-by-kind.test.ts`.
