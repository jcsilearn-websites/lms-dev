# AI Industry Ready: install and finish the program

The package: `backend/program-packages/ai-industry-ready.json` (four courses, four stages with a milestone each, a final assessment, four skills, completion
rules, three levels). Questions: `backend/program-packages/ai-industry-ready-questions/` (one CSV per course). Lesson texts:
[ai-industry-ready-lessons.md](ai-industry-ready-lessons.md).

## What the package contains

| Course (code)                               | Stage | Questions in its file | Assessment draws                         |
| ------------------------------------------- | ----- | --------------------- | ---------------------------------------- |
| LLM Foundations (AIIR-LLM)                  | 1     | 15 (tag `llm-core`)   | milestone: 10 of 15                      |
| GenAI & Prompt Engineering (AIIR-GEN)       | 2     | 15 (tag `gen-core`)   | milestone: 10 of 15                      |
| Data Analytics with Power BI (AIIR-PBI)     | 3     | 15 (tag `pbi-core`)   | milestone: 10 of 15                      |
| Cyber Security & Ethical Hacking (AIIR-SEC) | 4     | 15 (tag `sec-core`)   | milestone: 10 of 15                      |
| (same file, the cross-course questions)     | 4     | 12 (tag `final`)      | final assessment: all 12, three per area |

The final assessment sits in the security course because a question bank belongs to one course; its twelve questions cover all four areas and carry the skill of
their area. Completion: **80 % of the required items**, the four milestones passed, the final passed (all pass marks 60 %), and at least 50 % in each of the four
skills. Levels: Certified 50, Merit 70, Distinction 85.

## Install

Needs the owner connection, a college with an academic year and a term, and migrations applied (`pnpm db:migrate`).

```
pnpm program:install --file program-packages/ai-industry-ready.json --slug demo-nilgiri --dry-run
pnpm program:install --file program-packages/ai-industry-ready.json --slug demo-nilgiri
```

Expected: `4 courses, 4 offerings (draft), 8 modules, 17 items, 4 stages, skills 4 new + 0 reused`. Running it again changes nothing. The `--file` path is relative to
`backend/` (the command runs there), not to the repository root.

## Finish it on screen (13 steps)

The worker must be running (`pnpm dev` starts it): question imports are background jobs.

1. Sign in as the college administrator (password, then the code from the authenticator app).
2. **Training programs → AI Industry Ready.** Under **Batches** fill **New batch** and **Start date**, press **Add batch**.
3. Open the batch. Under **Trainers**, search your own name or e-mail address and press **Add trainer** (as instructor). This makes you the instructor of all
   four classes: an administrator may not write questions or publish without it.
4. **Classes → LLM Foundations → Question bank → Import many questions.** Choose `AIIR-LLM.csv`, **Check the file** ("All 15 rows are good"), **Add 15 questions**.
5. Do step 4 again for GenAI & Prompt Engineering (`AIIR-GEN.csv`, 15), Data Analytics with Power BI (`AIIR-PBI.csv`, 15) and Cyber Security & Ethical Hacking
   (`AIIR-SEC.csv`, **27**).
6. **Reload the page (F5).** The tag list was read before the import and is not refreshed by it.
7. **Classes → LLM Foundations → Edit content.** On the milestone item press **Questions and settings**, then **Add a random pool**, **Tag** `llm-core`, **How many**
   `10`, **Save questions**. Do the same in the other three courses with `gen-core`, `pbi-core`, `sec-core`.
8. In **Cyber Security & Ethical Hacking**, open **Questions and settings** of the **final assessment**: a random pool, tag `final`, how many `12`, **Save questions**.
   Never leave a tag on "Any tag": the pool would mix milestone and final questions.
9. Paste the lesson texts: **Edit content**, the **Edit** button of each lesson, paste its paragraphs from the lessons document, save. (Twelve lessons. Without
   this the lesson pages are empty.)
10. In each of the four classes: **Edit content → Publish course**.
11. **Training programs → AI Industry Ready → Details**: **Status** `active`, **Save details**.
12. Open the batch: search for each learner and press **Add learner**.
13. Set the batch **Status** to `running`, **Save batch**.

## Check

Sign in as one of the learners: **My programs → AI Industry Ready** shows four stages and "0 of 17 required items"; opening the LLM Foundations milestone and
pressing **Start** gives a paper of 10 questions.

## Decide before a real cohort

- **No time limit and one attempt** are the defaults of the five assessments. Set them under **Questions and settings** if you want an exam.
- Learners see their marks at once and never the correct answers (defaults).
- The final draws all twelve of its questions, so every learner gets the same questions. Add more
  `final` questions to vary it.
- The questions and lessons are a starting point written for this package, not reviewed by a subject expert. Read them before teaching.
- Unlock rules (for example "stage 2 opens after the stage 1 milestone") are not part of the package; add them under **Unlock rules** of a class if wanted.

## How this was checked

On 2026-12-10 the dry run, the install and a second install were run on the end-to-end test database (a freshly seeded demo college), and steps 1 to 13 were then
clicked through once by a temporary Playwright script against the real API and worker, ending with a learner starting the LLM milestone. Step 9 was done for one
lesson only. The script was not kept.
