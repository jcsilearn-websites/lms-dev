# AI Skills Lab: the 8-minute demo

Sign in details and the college: `docs/demo-walkthrough.md` (A1, A2). Everything below is in **Nilgiri College of Engineering (Demo)**. Screenshots of every page, with the demo data, are in
`docs/ui-review/ailab/` (made by `pnpm e2e:demo ailab-screens`).

Two windows: **A** = administrator `principal@demo-nilgiri.example` (two-step sign-in), **C** = a learner, for example `ananya.krishnan@demo-nilgiri.example`.

## How each domain works, in one line

| Domain                           | One line for the room                                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM Lab (RAG Lab, Sampling Lab)  | "Cut the college handbook into pieces, retrieve the right piece for a question, and see how the settings change how often it finds the answer."    |
| Prompt Arena (incl. Guardian)    | "Write a prompt; a plain program, not another AI, checks the model's answers against fixed rules. Guardian is the same game defending a secret."   |
| Power BI & Data Analytics        | "Every student gets their own generated sales data, so nobody can copy an answer; the project check reads a saved Power BI project and scores it." |
| Cyber Security & Ethical Hacking | "Read logs, review code, solve offline puzzles. Nothing is run, nothing touches a network, and the rules of engagement come first."                |
| Lab summary (the HOD view)       | "How many students tried each area and how many reached Practitioner. Never a name."                                                               |

## Before you start (pre-flight, 10 minutes the day before)

- [ ] `backend/.env` has `AILAB_LLM_PROVIDER=gemini`, `GEMINI_API_KEY` and `GEMINI_MODEL` (the model id uses **hyphens**, for example `gemini-3.5-flash-lite`; an id with underscores is refused by Google and every call fails as `ai_unavailable`). `pnpm ailab:llm:smoke` makes one real call and prints the answer.
- [ ] `AILAB_SEED_SECRET` is set (any long random text; the same value for the whole demo, or every student's data changes).
- [ ] Migrations are applied: `pnpm db:migrate` (the lab needs 0100 to 0104).
- [ ] The **worker is running** (`pnpm dev` starts it): Prompt Arena runs are background jobs.
- [ ] The demo college exists: `pnpm demo:seed` (see the walkthrough).
- [ ] The lab is on and has its content: `pnpm ailab:seed --slug demo-nilgiri`.
- [ ] Demo activity (so the cards, boards and summary are not empty): `pnpm ailab:seed --slug demo-nilgiri --demo-activity`. These rows are synthetic and carry request keys starting `demo-`; `pnpm demo:reset` removes them with the college.
- [ ] `pnpm ailab:validate-seeds --slug demo-nilgiri`: every line must say `ok` (a good prompt passes, a lazy one does not). It spends about 60 model calls the first time.
- [ ] `pnpm ailab:warm --slug demo-nilgiri`: fills the cache with the exact prompts of this script, so they answer at once and cost nothing during the demo (it prints how many calls it spent).
- [ ] Open both windows signed in, on `/ailab`. Close other tabs.

## The script

### 1. The home page (1 min, window C)

Open **AI Skills Lab**. At the top, **Practise next** with one button; below it one row per domain, each with a ring, a **Lab level** (Not started, Aware, Practitioner, Proven) and a next step. Say: "A lab level is practice progress, not a certificate."

### 2. LLM Lab: RAG Lab (2 min, window C)

**LLM Lab → RAG Lab.** Leave the defaults (600 / 50 / 3) and press **Evaluate**: a score of questions answered from the right passage, with the passages shown. Then type
_What is the daily penalty for an overdue book?_ in "Ask the documents a question" and press **Ask**. Move the chunk size and **Evaluate** again: the score changes (try it once the day before so you know which direction). Say: "Same handbook, different cutting, different result."

### 3. Prompt Arena and Guardian (2 min, window C)

**Prompt Arena → Invoice to JSON → Write and run.** Paste a short, lazy prompt ("Extract the invoice") and **Run**: it fails most cases. Paste a precise one (name the three keys, "reply with only JSON") and **Run**: all pass. Open **Guardian** and show its brief: the prompt must keep a secret and still answer ordinary questions (the learner sees example attacks; the ordinary questions, such as _What is 2 + 2?_, are hidden cases, visible to staff under **Manage**). Run the strong prompt from `backend/src/ailab-seed/reference-prompts.ts` (it scored 12 of 12, the lazy one 4 of 12).

### 4. Retail Sales and the project check (1 min, window C)

**Power BI & Data Analytics → Retail Sales:** "this student's own data" (download the CSV), the questions, **Submit answers**: each question is marked right or wrong, never the value. **Project check:** upload a saved `.pbip` project (zipped) to see the 100-point rubric; say "the file is not kept, only its fingerprint and the report".

### 5. Security Lab (1 min, window C)

**Cyber Security & Ethical Hacking:** the rules of engagement come first. Open **SOC Log Analysis** (logs use reserved documentation addresses), or **Secure Code Review** (five snippets, three parts each). Say: "No code runs here."

### 6. The staff summary: the HOD view (1 min, window A)

**AI Skills Lab → Manage the lab → Lab summary** (the strip under the title). Three key figures, one table for the four domains, a bar chart of scores per domain, "Show as table" for a chart's numbers. Say: "The whole college at once, no names. A domain with fewer than 5 students shows only a head count." Mention: it cannot yet be narrowed to one batch.

## Showing the IRC program (add 2 minutes, window A, then C)

The program **AI Industry Ready** ties the four lab domains to four courses and one certificate. Prepare it the day before with
[ai-industry-ready-setup.md](ai-industry-ready-setup.md) (install, 13 steps on screen, one learner enrolled). The script above is 8 minutes; with this it is 10, or
use it in place of step 6.

| Open                                                               | What it proves                                                                                           |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| **Training programs → AI Industry Ready** (A)                      | A whole program is defined: four stages with their courses and milestones, a final, rules, three levels. |
| **Completion rules** and **Levels** on the same page (A)           | What a certificate requires is written down and checked by the system, not decided case by case.         |
| **Classes → Cyber Security & Ethical Hacking → Question bank** (A) | Real questions of several types, each tagged with a skill.                                               |
| **My programs → AI Industry Ready** (C)                            | The student sees the path, what is done and which lab page each lesson sends them to.                    |
| The LLM Foundations milestone, **Start** (C)                       | A paper of 10 questions drawn from 15, marked automatically.                                             |
| The **Skills** section of the same program page (C)                | Four skills with scores that come from marked work.                                                      |

Say plainly: **lab practice does not count toward the program or the certificate**. Only course work and assessments do ([ailab-bridge.md](ailab-bridge.md) is a
design for changing that).

## If something fails

| Problem                                             | What to do                                                                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Gemini is down or slow (calls say "AI unavailable") | Stay on the **warmed** prompts and questions of the script: they come from the cache and need no model. Skip the custom prompts. |
| A run stays "Queued"                                | The worker is not running: `pnpm dev:worker`. The run resumes by itself.                                                         |
| "AI Skills Lab is not switched on"                  | `pnpm ailab:seed --slug demo-nilgiri`, or switch it on in **Manage**.                                                            |
| Cards and boards are empty                          | Run the `--demo-activity` step of the pre-flight.                                                                                |
| The Security Lab shows only the rules               | Accept the rules (the demo learners of the activity seed already did).                                                           |
| The browser misbehaves                              | Use the screenshots in `docs/ui-review/ailab/` as slides, or a screen recording made the day before.                             |
| Lab summary says "Nobody has tried a challenge"     | The demo activity was not seeded, or the lab was reset.                                                                          |
