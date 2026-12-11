---

id: gen-p-06
title: AI-assisted software work
minutes: 75
prerequisites:

- Python functions and unit testing ideas
- Basic Git

outcomes:

- Write a coding request that gives an assistant the context and constraints it needs
- Analyse AI-generated code to find defects that look plausible
- Design tests from the specification that would expose such defects
- Evaluate the security, dependency, licensing and learning risks of using an assistant

---

## Core explanation

### AI pair programming and code review

Coding assistants complete lines, answer questions about a codebase, and in _agent_ mode edit several files and run commands. Treat the assistant as a fast colleague who has not understood your requirements unless you wrote them down.

A useful request states:

1. The goal and the function signature or interface.
2. The rules, including edge cases ("empty list returns 0", "amounts are in paise, integers").
3. The environment: language version, allowed libraries.
4. What not to change.
5. How success will be checked.

Work in **small steps**. Ask for a plan before a large change, read the diff, run the tests, commit, continue. A diff of 40 lines can be reviewed; a diff of 900 lines is usually skimmed. For agent mode, use a separate branch, give it no production credentials, and require confirmation for commands that delete, install or send.

AI **code review** is a second pair of eyes, not an approver. It can point out unhandled errors or unclear names. It can also report problems that do not exist, and miss design errors that need knowledge of your system. A human who owns the code makes the decision. Do not paste confidential code or customer data into a tool your organisation has not approved.

### Test generation

Assistants are good at producing test scaffolding and listing cases you forgot. The danger is circular testing: if you ask for tests _of the code you show_, the tests tend to confirm what the code does, including its bugs. So derive tests from the **specification**:

- Give the rules and signature, not the implementation, when asking for cases.
- Compute expected values yourself for at least the boundary cases.
- Include boundaries (0, 1, just below and above a limit), invalid input and large input.
- Prefer a **property** where one exists: a statement true for all inputs, such as "splitting a total into parts always adds back to the total".
- See each new test fail at least once, for the right reason. A test that cannot fail proves nothing.

Coverage shows which lines ran, not whether the results were checked.

### Risks of AI-assisted code

| Risk                | What it looks like            | Control                    |
| ------------------- | ----------------------------- | -------------------------- |
| Plausible but wrong | Off-by-one, wrong rounding    | Spec tests, review         |
| Insecure patterns   | SQL built from strings        | Review, static analysis    |
| Invented packages   | Import that does not exist    | Verify before install      |
| Outdated APIs       | Removed function              | Official docs, CI          |
| Licence and origin  | Output resembling public code | Organisation policy, scans |
| Secrets exposure    | Keys pasted into a prompt     | Secret scanning, rules     |
| Skill erosion       | Cannot explain own code       | Explain it before merging  |

**Package hallucination** deserves care. A study of 16 code-generating models (Spracklen and colleagues, arXiv 2406.10279) found that at least 5.2 percent of recommended packages from commercial models and 21.7 percent from open-source models did not exist. These figures belong to the models and prompts in that study, not to every tool. The security consequence is that someone could publish a malicious package under a frequently invented name. Before installing, confirm the package on the official registry, check its maintainers and history, and pin the version.

GitHub's own guidance for Copilot Chat says generated code can look valid yet be wrong or insecure and should be reviewed and tested.

## Worked example

Specification: _split a bill of `total` paise among `n` people so that shares are integers, differ by at most 1, and add up to `total`. `n` must be at least 1._

Request to the assistant:

```text
Python 3.12, standard library only. Write split_bill(total: int, n: int) -> list[int].
total is in paise and >= 0. Shares are integers, differ by at most 1, and sum to
total. Raise ValueError if n < 1. Return the code only.
```

An illustrative first answer is `def split_bill(total, n): return [round(total / n)] * n`. It looks reasonable and passes a casual test such as `split_bill(100, 4)`. Now test the properties:

```python runnable
def first_try(total, n):
    return [round(total / n)] * n

def fixed(total, n):
    if n < 1:
        raise ValueError("n must be at least 1")
    base, extra = divmod(total, n)
    return [base + 1] * extra + [base] * (n - extra)

def holds(f, total, n):
    shares = f(total, n)
    return len(shares) == n and sum(shares) == total and max(shares) - min(shares) <= 1

for f in (first_try, fixed):
    failures = [(t, n) for t in range(0, 101) for n in range(1, 11) if not holds(f, t, n)]
    print(f.__name__, len(failures), failures[:3])

try:
    fixed(10, 0)
except ValueError as e:
    print("rejected:", e)
```

Output:

```text
first_try 709 [(1, 2), (1, 3), (1, 4)]
fixed 0 []
rejected: n must be at least 1
```

The first version fails 709 of the 1,010 combinations, while the single example `split_bill(100, 4)` would have passed. The property test came from the specification, so it does not care how the code was written. The corrected version uses integer division with remainder and distributes the extra paise one each.

Now the review step. Suppose the assistant also proposes this for looking up a bill:

```python docs
query = f"SELECT * FROM bills WHERE owner = '{owner}'"
cursor.execute(query)
```

The input is pasted into the SQL text, so a crafted value can change the query. The fix is a parameterised query, which sends the value separately: `cursor.execute("SELECT id, amount FROM bills WHERE owner = %s", (owner,))` (placeholder style varies by driver). It also selects only the needed columns.

## Common mistakes

- Accepting code because it runs once.
- Asking for tests from the implementation and trusting a green result.
- Installing a suggested package without checking that it exists and is the intended one.
- Giving an agent broad permissions and reading only its summary instead of the diff.
- Pasting secrets, private keys or customer records into a prompt.
- Submitting code you cannot explain in a viva or review.

## How this is done in industry

Organisations publish which assistants are approved, what data may be shared and how AI-written changes are reviewed. AI-written code passes through the same gates as any code: pull request, human reviewer, tests, static analysis, dependency and secret scanning. Some teams ask authors to say in the pull request what the assistant did and what the author verified. Measured productivity gains vary with the task and the developer, so measure in your own team instead of assuming them.

A general failure pattern is **review fatigue**: the volume of generated change grows faster than the time to read it, approvals become automatic, and defects arrive in production with a green tick. Small changes and clear ownership are the countermeasure.

## Check yourself

1. Why derive tests from the specification and not from the code?
2. A suggested import is unfamiliar. What do you do before installing?
3. An AI reviewer approves a change. Is it safe to merge?
4. What does 100 percent line coverage prove?

### Answers

1. Tests derived from the code tend to repeat its assumptions, so they pass while the behaviour is wrong.
2. Check the official registry and project page, maintainers and history, and pin the version; do not install on the model's word.
3. Not by that alone. A human owner reviews, and tests and scans must pass.
4. Only that each line ran, not that its results were checked.

## Do this now

Ask an assistant for a function that returns the second largest distinct value in a list. Before reading the answer, write five tests, including duplicates and a one-item list. You are done when you have run your tests against its code and recorded what passed, what failed, and what the specification should have said.

## Practise it

Use the secure code review exercises in the Security Lab of the AI Skills Lab to practise spotting defects in code you did not write. Then complete the code part of the Generative AI and Prompt Engineering Practitioner assignment, disclosing how you used AI.

## Further study

- GitHub Docs, Responsible use of Copilot Chat: [docs.github.com](https://docs.github.com/en/copilot/responsible-use/chat-in-github)
- "We Have a Package for You", Spracklen and others: [arXiv 2406.10279](https://arxiv.org/abs/2406.10279)
- OWASP Cheat Sheet Series, SQL Injection Prevention
