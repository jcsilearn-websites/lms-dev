# Ten things to click first

Start the app from the repository root with `pnpm dev`. The college is `http://demo-nilgiri.localhost:5173`; passwords and the
administrator's two-step secret are in `.demo/demo-nilgiri.json` (never show that file on a projector).

1. Sign in as the learner `madhumitha.raja@demo-nilgiri.example` and open `/ailab/path`. Four domains, three levels each, one "Next step".
2. Click the next step. Read one lesson: outcomes, core explanation, worked example with code, common mistakes, industry practice.
3. Back on the path, open an Advanced level (for example Cyber Security) and open its first lesson. This is the depth an HOD will probe.
4. Open a module quiz, answer two questions, submit, and read the explanations shown at once.
5. Open a level assignment and read its brief, starter files and rubric.
6. Open the industry capstone (end of the career path).
7. Sign in as the administrator and open `/training/curriculum`: programme outcomes, course outcomes and their mapping, hours, modules, topics.
8. On that page press "Print or save as PDF" and look at the print preview before printing anything in front of anyone.
9. Open `docs/curriculum/outcomes.md` and say aloud that the PO mapping is a DRAFT for the Board of Studies.
10. Skim `docs/curriculum/key-audit.md` and `docs/curriculum/REPORT.md` ("What needs a human expert") before claiming anything about quality.

Do not run `demo:reset` before the visit: it would remove the installed track (after a reset: `pnpm demo:seed`,
then `pnpm curriculum:pro:install --slug demo-nilgiri --demo-activity`, which takes several minutes).
