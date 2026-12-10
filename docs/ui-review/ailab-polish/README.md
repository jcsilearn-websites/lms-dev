# AI Skills Lab polish (Step 16): what changed and why

Audit of the old screens: [audit.md](audit.md). Old screens: `before/`. New screens (same file names, for presentations): [`../ailab/`](../ailab/).
Contact sheets (before on the left, after on the right; long pages are cropped):
[home](contact-1-home.png), [LLM Lab](contact-2-llm-lab.png), [Prompt Arena](contact-3-prompt-arena.png), [Data](contact-4-data.png),
[Security](contact-5-security.png), [staff](contact-6-staff.png).

The shared pieces are in `frontend/src/features/ailab/components/` (header, item list, meta row, verdict, result list, split layout,
action bar, tabs, figure row, staff navigation). Principles taken from enterprise learning platforms; no branding, assets, text or code.

| Page group  | Change                                                                                                    | Why                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| All pages   | One header: way back, domain icon and name, title, one sentence, one action                               | The reader always knows where they are                       |
| Home        | "Practise next" with the page's one primary button; one row per domain with ring, level, count, next step | Says what to do; no card inside a card                       |
| Lists       | One panel of rows with labelled facts and a button per row                                                | Facts line up and can be compared                            |
| LLM Lab     | Settings beside the question and leaderboard; sliders in the theme colour; call counter in the header     | Less scrolling between a setting and its effect              |
| Challenges  | Brief and files beside the work (stacked on a phone); the submit bar stays in view with the attempts left | Instructions stay visible while answering                    |
| Results     | Aligned rows with an icon and a word                                                                      | Readable without colour                                      |
| Lab summary | Figure row, one table for the four domains, one chart each, one quiet note                                | Reads like an analytics page; the 5-member rule is unchanged |
| Staff pages | Shared navigation strip; challenge editor beside the answer lookup                                        | One place to move between them                               |

Left as they were: the rules of engagement screen, the staff forms' own fields. Not shown because the data does not exist: difficulty,
estimated time, last-attempt date on the lists, and "where you left off" (nothing records when a learner last worked).
