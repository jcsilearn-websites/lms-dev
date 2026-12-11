---

id: gen-f-06
title: AI for productivity, with verification
minutes: 60
prerequisites:

- Prompt anatomy
- Responsible use and academic integrity

outcomes:

- Write prompts for drafting and summarising that stay tied to a supplied source
- Analyse a summary against its source for invented, missing and changed facts
- Design a study routine that uses AI for practice and checks it against trusted sources
- Evaluate how much verification a task needs from the cost of being wrong

---

## Core explanation

### Writing and summarising with verification

A model is good at turning rough material into a clean draft: an email, meeting notes, a project abstract. It is less reliable at keeping every fact. Three kinds of error appear in summaries:

- **Invented**: a detail that is not in the source.
- **Missing**: an important point dropped, often an exception or condition.
- **Changed**: a number, name, date or the direction of a statement altered, such as "may" becoming "will" or "not allowed" losing its "not".

Reduce them with the prompt: paste the source between delimiters, say "use only this text", ask for the numbers and dates to be copied exactly, ask it to list conditions and exceptions, and allow "not stated". For long documents, summarise section by section and combine, then compare with the original. Then verify. Prompting lowers the error rate; only checking finds the errors that remain.

A fast verification routine: highlight every number, date, name, "not", "only", "unless" and deadline in the source; confirm each appears correctly in the summary; then read the summary and ask for the source line behind each sentence.

For your own writing, keep your voice and your claims. Ask for feedback ("where is my argument unclear?") rather than a rewrite when the aim is to learn.

### Research and study with verification

An assistant can explain a concept at your level, generate practice questions, quiz you, suggest search terms and show a second worked example. It can also produce **fake references**: a convincing author, title and journal that do not exist, or a real paper credited with a claim it does not make. Never cite anything you have not opened.

For research:

1. Ask for concepts and keywords, not for the final answer.
2. Search in official documentation, standards, textbooks and libraries.
3. Open each source and read the part that supports the claim.
4. Record what you verified and where.

For study, use **active recall**: ask the model to question you one item at a time, answer from memory, then compare with your textbook. Reading a smooth explanation feels like learning but is not the same as being able to reproduce it. A model can also mark you wrongly, so when its marking and your textbook disagree, the textbook or your faculty wins.

**How much checking?** Scale it to the cost of being wrong. A list of project name ideas needs a glance. An exam answer, a number in a report or a database command needs a check against a primary source or a test. A command that deletes data, a medical or legal statement, or anything affecting another person needs independent verification before use.

## Worked example

A fictional circular and a generated summary (illustrative output).

```text
Source: The lab will be closed on 12 and 13 February 2027 for maintenance.
Students with pending experiments may use Lab 2 from 14:00 to 17:00 only,
with permission from the lab in-charge. Fines are not applicable.

Summary: The lab closes 12 to 13 February 2027. Students can use Lab 2 from
14:00 to 17:00. Fines apply for late submissions.
```

Errors in the summary: the condition "with permission from the lab in-charge" is **missing**, and "Fines are not applicable" has become "Fines apply for late submissions", which is **changed** and **invented** at once. The program below catches part of this by looking for numbers and key words that should survive.

```python runnable
import re

source = ("The lab will be closed on 12 and 13 February 2027 for maintenance. "
          "Students with pending experiments may use Lab 2 from 14:00 to 17:00 "
          "only, with permission from the lab in-charge. Fines are not applicable.")
summary = ("The lab closes 12 to 13 February 2027. Students can use Lab 2 "
           "from 14:00 to 17:00. Fines apply for late submissions.")

def numbers(text):
    return set(re.findall(r"\d+(?::\d+)?", text))

print("numbers lost:", sorted(numbers(source) - numbers(summary)))
print("numbers added:", sorted(numbers(summary) - numbers(source)))
def words(text):
    return set(re.findall(r"[a-z]+", text.lower()))

for word in ("permission", "only", "not"):
    if word in words(source) and word not in words(summary):
        print("missing word:", word)
```

Output:

```text
numbers lost: []
numbers added: []
missing word: permission
missing word: only
missing word: not
```

All the numbers match, yet the summary is badly wrong. A numeric check alone would have passed it. The word check hints at the problem, but it also cannot judge meaning: a person must read both texts side by side.

## Common mistakes

- Summarising a document you never read, then repeating the summary as fact.
- Checking only numbers and not conditions or negations.
- Citing a reference a chatbot supplied without opening it.
- Asking the model to confirm its own answer and counting that as a second source.
- Using AI so much during revision that you cannot answer without it.

## How this is done in industry

Support, legal, finance and engineering teams use drafting and summarising to save time, but keep a named person accountable for what is sent. Common practice is to show the source next to the summary, require citations to passages that a reader can open, and sample outputs for review. Higher-risk documents get a full human check; low-risk ones are spot-checked.

The trade-off is time saved against time spent checking. If verification takes as long as writing from scratch, the tool did not help for that task. A frequent failure pattern: meeting notes generated automatically assign an action to the wrong person, nobody reads them closely, and the task is not done.

## Check yourself

1. Name the three kinds of summary error with one example of each.
2. Why is a reference given by a model not yet a source?
3. Which needs more verification: a list of club event names, or a command that drops a table?

### Answers

1. Invented (a fine that does not exist), missing (a permission condition dropped), changed ("not applicable" turned into "apply").
2. It may not exist or may not say what is claimed; only opening and reading it makes it a source.
3. The command: a mistake destroys data, so read it, test it on a copy and take a backup; a bad event name costs little.

## Do this now

Summarise one page of your own lecture notes with an approved tool, then run the highlight routine on it. It worked if you can list every claim you checked and any error found, or state that you found none.

## Practise it

This lesson is exercised in the Generative AI and Prompt Engineering Foundation assignment: draft, summarise and show your verification. In the AI Skills Lab you can also use the "LLM Lab" RAG Lab to see how grounded answers are tied to documents and when "Not found" appears.

## Further study

- NIST AI 600-1, [Generative AI Profile](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence), on confabulation.
- Google AI for Developers, [Prompt design strategies](https://aistudio.google.com/docs/prompting-strategies).
