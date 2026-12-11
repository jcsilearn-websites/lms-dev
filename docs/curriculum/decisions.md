# Decisions made while the owner was asleep (Step 17, 10 to 11 December 2026)

| # | Decision | Reason | Alternative rejected |
| - | -------- | ------ | -------------------- |
| 1 | One writer agent per domain and level, each given the blueprint and the style guide | 110 lessons and 1,000+ questions could not be written in one pass | One writer for everything: too slow, and the context would not hold it |
| 2 | Exit-exam questions are held out (`"pool": "exit"`): no practice quiz draws them | A learner must not have seen the exam's questions in practice | Drawing exams from the quiz pools |
| 3 | Practice quizzes show answers and explanations at once (`immediate` visibility, migration 0105); exams do not | The explanations are the teaching part of a practice quiz | Reusing "after close": the quizzes never close |
| 4 | Rich text gained code blocks and tables (validated JSON allow-list, same rules as the rest) | A technical course without them is unreadable | Rendering Markdown or HTML: the product never stores HTML |
| 5 | The loader is `installProgram` (structure) followed by the product's own services, with `curriculum_keys` content hashes for idempotency | Every rule the product enforces applies to the content too | Inserting rows with SQL |
| 6 | The new programme has its own code `AIIR-PRO`; the starter package `AIIR` is untouched | Given in the task: the installer refuses upgrades | Upgrading the starter |
| 7 | No unlock rules between levels; the career path shows the recommended order only | An HOD must be able to open any level at once in a demo | Hard gating by level exam |
| 8 | The CO to PO/PSO mapping is a draft against a PO list taken from general knowledge, marked unverified | The college's own PO and PSO statements are not available | Inventing PSOs and presenting them as the college's |
| 9 | Starter files ending `.md` or `.json` are attached as `.txt` | The upload allow-list does not accept them, and widening an allow-list is forbidden | Adding the extensions |
| 10 | Module titles in the local demo college were renamed by one owner-connection SQL update after the first install | The titles changed to thematic ones and the installer does not rename existing modules | Resetting the demo college (forbidden) |
| 11 | The two screens live at `/ailab/path` (learner) and `/training/curriculum` (staff with `training.manage`) | Both sections already exist and are lazy, so the entry chunk does not grow | A new top-level section |
| 12 | The blind key audit used two solvers for Advanced and final questions and one solver for the rest | Time; the highest-stakes questions got the double check | Two solvers everywhere |
| 13 | About 14 questions reworded after the audit were not solved again | Time; each rewording only removed a second reading | A second audit round |
| 14 | The usage limit interrupted writing before about 04:00; work resumed from the files already on disk | Nothing was lost: each lesson is its own file | None |
