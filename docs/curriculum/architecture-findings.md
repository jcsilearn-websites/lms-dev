# What the product could and could not carry (phase 0 findings)

| Need                               | Found                                                                       | What was done                                                         |
| ---------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Programme with levels and domains  | `training_programs`, stages, batches (ADR 0028)                             | Used as is; new code `AIIR-PRO`, 12 courses plus a capstone course    |
| Lesson text                        | Content items with validated rich text; the program package carries no body | Loader writes bodies through the content service                      |
| Code and tables in lessons         | Not in the rich-text allow-list                                             | Added `codeBlock` and `table` to server validation, reader and editor |
| Question pools                     | Slots draw by tag, difficulty and count                                     | Tags per module, with a separate exit-pool tag                        |
| Explanations after a practice quiz | `answers_visibility` allowed never, after close, after release              | Added `immediate` (migration 0105)                                    |
| Assignments and rubrics            | Built (ADR 0018)                                                            | Used as is; starter files attached                                    |
| Upload types                       | `.md` and `.json` not accepted                                              | Attached as `.txt`; allow-list unchanged                              |
| Outline for a learner              | No place that shows domain, level and progress together                     | `curriculum` module and two screens                                   |
| Repeatable loading                 | The installer refuses upgrades                                              | `curriculum_keys` content hashes                                      |

Not used on purpose: unlock rules (decision 7), certificates (no approval was part of the task; the certificate module
works with this programme as with any other).
