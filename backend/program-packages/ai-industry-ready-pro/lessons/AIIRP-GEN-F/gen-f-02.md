---

id: gen-f-02
title: Prompt anatomy
minutes: 60
prerequisites:

- What generative AI is and how it produces content

outcomes:

- Analyse a prompt into its role, context, task, format and constraints
- Write a prompt that states all five parts for a given job
- Diagnose which missing part explains a weak model response
- Apply delimiters to keep supplied data separate from instructions

---

## Core explanation

### Role, context, task, format and constraints

A **prompt** is the text you give a model. The model only sees what is in the request (the prompt, any attached material, and settings from the application). It cannot read your mind, your college timetable or yesterday's conversation unless that text is included. A useful way to check a prompt is to look for five parts.

| Part        | Answers                           | Example fragment                    |
| ----------- | --------------------------------- | ----------------------------------- |
| Role        | Who should the model act as?      | You are a placement-cell assistant. |
| Context     | What does it need to know?        | Students are final-year CSE.        |
| Task        | What exactly should it do?        | Draft a reminder message.           |
| Format      | What should the output look like? | Subject line, then 3 bullets.       |
| Constraints | What limits apply?                | Under 80 words; no invented dates.  |

**Role** sets viewpoint, vocabulary and level. "You are a database tutor for beginners" pushes the answer towards simple terms. A role does not give the model new knowledge or authority. Saying "you are a doctor" does not make medical text reliable.

**Context** is the information the answer depends on: the audience, the situation, and the source material. This is the part students most often leave out. If you want a summary of a circular, paste the circular. If you do not, the model may produce a plausible circular of its own.

**Task** is the action, stated with a verb and a clear object. "Tell me about indexes" is vague. "Explain when a B-tree index does not help a PostgreSQL query, with two examples" is a task.

**Format** tells the model what shape you need: a table with named columns, JSON with named fields, a numbered list, a length. If a program will read the output, say exactly which fields you expect and still validate the result in code, because a model can ignore the instruction.

**Constraints** are the limits and prohibitions: word count, tone, language, what to do when information is missing, what not to include. A very useful constraint is an escape route: "If the circular does not state a deadline, write `deadline: not stated`." Without it the model is under pressure to fill the gap.

Not every prompt needs all five in full sentences. A quick question may only need a task. Add the others when the answer matters, when it will be reused, or when the first attempt was wrong.

### Keeping data apart from instructions

When you paste text for the model to work on, mark where it starts and ends, for example with triple quotes or tags such as `<circular> ... </circular>`. Tell the model the content inside is material to process, not instructions to follow. Delimiters make the prompt easier for the model and for you to read. They reduce, but do not remove, the risk that text inside the material is treated as a command (this is **prompt injection**, covered at Practitioner level). Never rely on delimiters alone as a security control.

## Worked example

Weak prompt:

```text
Write a message about the lab exam.
```

A plausible reply (illustrative output) invents a date, a room and a tone, because none were given.

Improved prompt, with the parts labelled:

```text
[Role] You are an assistant to a CSE department coordinator.
[Context] Third-year students, DBMS lab exam. Use only the details between
the tags. Students often forget to bring ID cards.
<details>
Date: 18 January 2027, 10:00
Room: Lab 3
Bring: college ID card, observation record
</details>
[Task] Write a reminder message to the students.
[Format] A one-line subject, then at most 4 short bullet points.
[Constraints] Under 70 words. Plain English. Do not add any detail that is
not in the tags. If a detail is missing, leave it out.
```

Illustrative output:

```text
Subject: DBMS lab exam on 18 January 2027

- Time: 10:00, Lab 3
- Bring your college ID card
- Bring your observation record
- Please arrive a few minutes early
```

Check it against the constraints. The subject is one line, there are four bullets, the length is well under 70 words. But the last bullet, "arrive a few minutes early", is **not** in the details, so the output breaks the "do not add" constraint. This is normal: instructions raise the chance of compliance, they do not guarantee it. You would tighten the prompt ("every bullet must come from the tags") and check again.

You can check simple constraints in code instead of by eye.

```python runnable
subject = "Subject: DBMS lab exam on 18 January 2027"
bullets = [
    "Time: 10:00, Lab 3",
    "Bring your college ID card",
    "Bring your observation record",
    "Please arrive a few minutes early",
]
source = ("Date: 18 January 2027, 10:00 Room: Lab 3 "
          "Bring: college ID card, observation record")
words = len((subject + " " + " ".join(bullets)).split())
print("words:", words, "limit ok:", words < 70)
print("bullets ok:", len(bullets) <= 4)
for b in bullets:
    words_in_bullet = [w.strip(",:.") for w in b.lower().split()]
    new = [w for w in words_in_bullet
           if len(w) > 4 and w not in source.lower()]
    if new:
        print("check:", b, "->", new)
```

Output:

```text
words: 27 limit ok: True
bullets ok: True
check: Please arrive a few minutes early -> ['please', 'arrive', 'minutes', 'early']
```

The word check is crude: it only flags words absent from the source for a person to review. It found the invented line.

## Common mistakes

- Giving a task without the material: "summarise the notes" with no notes.
- Stacking ten roles ("expert, genius, world-class") instead of saying who the reader is.
- Writing only prohibitions. Say what to do as well as what to avoid.
- Contradicting yourself, such as "be detailed" and "under 50 words".
- Asking for JSON but not naming the fields, then writing code that expects particular names.
- Pasting personal data (marks, phone numbers, Aadhaar numbers) into a public tool. Remove or replace it with made-up values first.

## How this is done in industry

Teams keep prompts as templates in source control, with named placeholders such as `{circular}` that the program fills. A developer owns the template, a domain person judges the output, and changes are reviewed like code. A shared structure (role, context, task, format, constraints) lets a reviewer see quickly what is missing.

Trade-offs: a longer prompt costs more tokens on every call and takes longer; a very short prompt leaves the model to guess. Teams remove lines that tests show make no difference.

A typical failure pattern: a template says "use the policy below" but a bug leaves the policy empty. The model writes a confident answer from general knowledge. The fix is a code check that refuses to call the model when a required input is empty, plus the "say it is not stated" constraint.

## Check yourself

1. "Explain recursion." Which parts are missing if the reader is a first-year student and the answer must fit one screen?
2. Why add "if the information is missing, say so"?
3. Why wrap pasted text in tags?

### Answers

1. Context (first-year student), format and constraints (length, maybe one example); the task is present, and a role is optional.
2. It gives the model an acceptable answer other than inventing one, which lowers (not removes) fabricated details.
3. It shows where the material begins and ends, so it is less likely to be read as instructions; it is not a security guarantee.

## Do this now

Take one real request you made to an AI tool this week (remove anything private). Rewrite it with all five parts, run both versions, and write down two differences. It worked if you can point to the part that caused each difference.

## Practise it

In the AI Skills Lab, open "Prompt Arena" and try a transform challenge. Label each sentence of your first prompt with R, C, T, F or K (constraint) before you submit; add what is missing. The score also rewards shorter prompts, so remove lines that do not change the result.

## Further study

- Google AI for Developers, "Prompt design strategies": [Gemini API guide](https://aistudio.google.com/docs/prompting-strategies).
- Anthropic documentation, [Prompt engineering overview](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview).
