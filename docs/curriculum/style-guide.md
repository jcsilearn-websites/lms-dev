# Style guide: AI Industry Ready, Professional Track

Every writer follows this exactly. The files are read by a program (`pnpm curriculum:check`, `pnpm curriculum:pro:install`), so the formats are strict.
The reader is a second to final year B.E./B.Tech CSE student in India; the reviewer is a senior CSE head of department who will look for depth, correctness and honesty.

## Where things go

```
backend/program-packages/ai-industry-ready-pro/
  lessons/<COURSECODE>/<lessonId>.md
  questions/<COURSECODE>.json          (final bank: questions/AIIRP-CAP.json)
  assignments/<assignmentId>.json
  assets/<assignmentId>/<file>         (starter files: .csv .txt .md .json only, small, fictional data)
docs/curriculum/blueprint.json         (course codes, lesson ids, topics: do not change it)
docs/curriculum/sources/<COURSECODE>.md  (your fact log)
```

## Voice

Plain, direct, technical English. Second person for tasks. No marketing, no filler ("in today's fast-paced world"), no emoji, no exclamation marks. Define a term the first time. Indian spelling is not required; British or American, consistent within a file. Indian context where it helps (DPDP Act, CERT-In, IndiaAI, Indian retail, banking, UPI), always with fictional organisations.

## Lesson format

Front matter then the body. Only these Markdown elements are supported: `##` and `###` headings, paragraphs, `**bold**`, `*italic*`, `` `inline code` ``, `[text](https://...)` links, `-` bullet lists, `1.` numbered lists (one nesting level, 2 or 3 spaces), `>` callouts (start with `> **Note:**`, `> **Warning:**` or `> **Key idea:**`), pipe tables (header row plus `|---|` row; short cells; no pipes or line breaks inside a cell), fenced code blocks. No images, no HTML, no `#` title (the title comes from the front matter), no `####`, no horizontal rules, no footnotes.

```
---
id: llm-f-01
title: Tokens, tokenisation and cost
minutes: 60
prerequisites:
  - Basic Python
outcomes:
  - Explain how an LLM generates text one token at a time
  - Apply the BPE merge procedure to a small word list
  - Calculate the token cost of a request from its parts
---

## Core explanation
### <topic heading>
...
## Worked example
...
## Common mistakes
...
## How this is done in industry
...
## Check yourself
1. Question?
2. Question?
3. Question?

### Answers
1. ...
## Do this now
...
## Practise it
...
## Further study
- Official documentation or standard by title. A URL only if you fetched it and it loaded.
```

Rules:
- The eight `##` sections above, in that order, all present. Under "Core explanation" use one `###` per topic of the lesson in the blueprint (more if useful). Every blueprint topic of your lesson must be taught properly, not just mentioned.
- Length (words in the body, code included): Foundation 1000 to 1500, Practitioner 1100 to 1700, Advanced 1200 to 2000. No padding: every paragraph must teach something.
- 3 to 5 outcomes, each starting with a Bloom verb (Explain, Compare, Apply, Calculate, Analyse, Evaluate, Design, Write, Diagnose, Configure, ...). Never "Understand" or "Learn".
- "Worked example" needs real numbers, real code, a real prompt with a plausible output (label model output "illustrative output"), a real log excerpt, or a real DAX/M measure. Show the steps and the result. Arithmetic must be right: compute it, do not guess.
- "How this is done in industry": tools, roles, team practice, trade-offs, and at least one failure pattern described in general terms (no invented companies or incidents presented as real).
- "Check yourself": 3 to 5 questions with answers, answers explain why.
- "Do this now": one task of 5 to 15 minutes with a way to know it worked.
- "Practise it": name the lab or assignment. Labs that exist in the platform (AI Skills Lab, in the left menu): "LLM Lab" (RAG Lab, Sampling Lab), "Prompt Arena" (including the Guardian defence challenge), "Power BI and Data Analytics" (Retail Sales challenge, Project check), "Security Lab" (SOC log analysis, secure code review, offline CTF). Name your level's assignment as "the <Domain> <Level> assignment". Do not invent other labs.

## Code blocks

Info string: a language, then one marker. Languages: `python`, `sql`, `sh`, `dax`, `m`, `text`, `json`, `yaml`.

- ` ```python runnable ` : standard library only, no network, no files outside the current directory, no input(), finishes in under 10 s, prints its result.
- ` ```sql runnable ` : PostgreSQL 17, self-contained: it creates its own tables (use `CREATE TEMP TABLE`), inserts rows and selects. No extensions, no roles, no DROP of anything it did not create.
- ` ```sh runnable ` : POSIX shell, no network, no sudo, writes only in the current directory.
- ` ```dax docs ` / ` ```m docs ` : cannot be executed here; check function names and syntax against Microsoft's documentation.
- ` ```python docs ` (etc.) for code that needs a third-party library or a network: check it against official documentation.
- `text`, `json`, `yaml` blocks need no marker (logs, prompts, outputs, configs).

Every `python`, `sql`, `sh`, `dax`, `m` block MUST carry `runnable` or `docs`. Prefer runnable. Run your runnable Python yourself and paste output that matches. A "Output:" block after a runnable block is a `text` block.

## Facts and honesty (strict)

- Verify anything fast-changing against a primary source (official documentation, standards body, regulator, vendor docs) with web search and fetch: model family names, product names and statuses, standard version numbers, law dates, certification outlines.
- Log each verified claim in `docs/curriculum/sources/<COURSECODE>.md` as a table row: `| claim | URL | retrieved 2026-12-10 | lesson |`. Only URLs you actually fetched or saw in a search result from that source; if a fetch failed and you rely on a search snippet, say "search result" in the claim cell.
- Never invent statistics, benchmark scores, prices, dates, URLs, quotes or citations. If you cannot verify a fact, leave it out, or write "(not verified)" visibly next to it.
- Do not hard-code prices. Use made-up parameters ("suppose input costs p units per 1,000 tokens").
- Write "as of December 2026" next to volatile facts.
- Paraphrase everything. No copied text.

## Safety rules (security content)

Teach concepts, detection, defence and lab-safe practice. For an attack class: what it is, how it is detected, how it is fixed, and at most a textbook-level illustration (for example the classic `' OR '1'='1` idea explained in order to show the parameterised fix). Name intentionally vulnerable training applications (DVWA, OWASP Juice Shop, WebGoat) for practice in an isolated lab. NEVER: working attack chains, weaponised payloads, malware code, evasion or persistence techniques, credential theft tooling, instructions aimed at real systems. Only fictional organisations, `example.com` / `.test` domains, and addresses from 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. Fake secrets must look fake (`FAKE-KEY-000`). Always state that testing needs written authorisation.

## AGI seminar (llm-a-09 to 11)

Critical literacy, not engineering. Present the main positions fairly, label claims as claims and say who holds them in general terms, state no forecast as fact, and give students questions to examine a claim with.

## Question bank format

A JSON array. Strings that students see are Markdown (the same subset as lessons, so a stem may contain a fenced code block or a table).

```json
{
  "id": "llm-f-q001",
  "lesson": "llm-f-01",
  "outcomes": [1],
  "type": "single_choice",
  "difficulty": "easy",
  "bloom": "apply",
  "scenario": true,
  "stem": "A prompt has 1,200 tokens ...",
  "options": [
    { "text": "...", "correct": true },
    { "text": "..." },
    { "text": "..." },
    { "text": "..." }
  ],
  "explanation": "Two to five sentences saying why the answer is right and why the tempting ones are not. See the lesson Tokens, tokenisation and cost.",
  "source": "optional: only for time-sensitive facts"
}
```

- `type`: `single_choice` (4 options, one correct), `multiple_choice` (4 or 5 options, 2 or 3 correct; add `"partialCredit": true`), `true_false` (`"answer": true|false`, no options; use rarely), `matching` (`"pairs": [["left","right"], ...]`, 3 to 5 pairs), `ordering` (`"sequence": ["first","second",...]` in the CORRECT order, 4 to 6), `fill_blank` (stem has `___`; `"blanks": [["accepted","also accepted"]]`, one list per blank; only for short unambiguous terms), `numeric` (`"numeric": {"value": 12.5, "tolerance": 0.1}`; the stem states units and rounding).
- `pool`: omit it for a module quiz question; `"pool": "exit"` for a held-out level exit exam question (never shown in a quiz). At least 36 exit questions per level, spread over its modules.
- `lesson` is the lesson the question tests; `outcomes` are the 1-based outcome numbers of that lesson it tests. EVERY outcome of EVERY lesson must be tested by at least one question.
- `difficulty`: easy | medium | hard. `bloom`: remember | understand | apply | analyze | evaluate | create.
- Mix per level (about): Foundation 35 % easy, 45 % medium, 20 % hard; Practitioner 20/50/30; Advanced 10/45/45. Foundation: at most 35 % remember. Advanced: at least 60 % `scenario: true` with a realistic artefact in the stem (log excerpt, DAX measure, prompt with output, RAG trace, architecture description, IAM policy, CI config, query plan, cost table).
- Types per bank: at least 70 % single or multiple choice, and at least 3 other types used.
- Distractors come from real misconceptions and are plausible. No "all of the above", "none of the above". Avoid negative stems ("which is NOT"). The correct option must NOT be systematically the longest: make distractors as long and as specific as the answer.
- Order options so the correct position is spread evenly over A, B, C, D across your file.
- No two questions that test the same fact the same way. Do not reuse questions from `backend/program-packages/ai-industry-ready-questions/`.
- A question must be answerable from its stem plus the lesson, with exactly one defensible key. Calculate numeric answers with code.

## Assignment format

```json
{
  "id": "llm-f-assignment",
  "course": "AIIRP-LLM-F",
  "title": "...",
  "hours": 6,
  "maxPoints": 100,
  "brief": "Markdown with sections: ## Situation, ## Your task, ## Deliverables, ## Starter material, ## How to submit, ## Academic integrity and AI use",
  "assets": ["tickets.csv"],
  "submission": { "text": true, "file": true, "link": true },
  "rubric": {
    "title": "...",
    "criteria": [
      {
        "title": "...",
        "description": "...",
        "levels": [
          { "title": "Missing or poor", "description": "...", "points": 0 },
          { "title": "Developing", "description": "...", "points": 8 },
          { "title": "Proficient", "description": "...", "points": 14 },
          { "title": "Excellent", "description": "...", "points": 20 }
        ]
      }
    ]
  }
}
```

5 or 6 criteria, exactly 4 levels each, the top levels sum to `maxPoints`. The AI-use note: AI tools are allowed with disclosure (which tool, for what, what you checked); the work must be explainable by the student in a viva. A file submitted must not be a program or script (the platform refuses them): ask for code inside a text, PDF or ZIP of documents, or pasted into the text box.
