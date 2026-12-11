---

id: llm-a-06
title: LLM security and red teaming
minutes: 90
prerequisites:

- Agents and tool use
- Web security basics such as authorisation and output encoding

outcomes:

- Analyse the trust boundaries and threats of an LLM application
- Distinguish direct from indirect prompt injection and design layered defences
- Design a scoped and authorised red team test plan
- Calculate an attack success rate and its uncertainty

---

## Core explanation

### LLM threat model and prompt injection

A model reads instructions and data as one stream of tokens. There is no reliable boundary inside it that says "this part is only data". **Prompt injection** exploits that: text causes the model to follow someone else's instructions. In **direct** injection the user types it. In **indirect** injection it sits in content the system reads later, such as a web page, email, PDF, code comment or tool description. Indirect injection is often more dangerous because the victim is an honest user.

Draw the data flow and mark every source of text the model sees and every action its output can cause. A useful rule, often called the **lethal trifecta** (a name from Simon Willison), is that serious data theft becomes possible when one agent has all three of: access to private data, exposure to untrusted content, and a way to send data out. Remove one.

The OWASP Top 10 for LLM Applications, 2026 edition, lists:

| ID    | Risk                             |
| ----- | -------------------------------- |
| LLM01 | Prompt Injection                 |
| LLM02 | Sensitive Information Disclosure |
| LLM03 | Excessive Agency                 |
| LLM04 | Supply Chain                     |
| LLM05 | Data and Model Poisoning         |
| LLM06 | Unbounded Consumption            |
| LLM07 | Misinformation                   |
| LLM08 | Hidden Context Exposure          |
| LLM09 | Vector and Embedding Weaknesses  |
| LLM10 | Improper Output Handling         |

Defences work in layers, and none of the text-based ones is a guarantee:

1. **Authorisation outside the model.** Every tool checks the human user's rights. A model cannot grant what the code refuses.
2. **Least agency.** Only the tools the task needs, read-only where possible, short-lived narrow credentials.
3. **Separate privileges.** A model that reads untrusted text has no tools and returns only structured fields, checked by code, to the part that acts.
4. **Handle output as untrusted input.** Encode it for HTML, never execute it directly, parameterise any query. Restrict links and images that your page loads automatically, because a loaded address can carry data out.
5. **Egress allowlists, human approval for consequential actions, logging and rate limits.**
6. Filters, classifiers and careful prompts lower the success rate. Treat them as noise reduction.

Never put a secret in a system prompt. Assume it can be extracted.

### Red teaming an LLM application

**Red teaming** is authorised, goal-directed testing that tries to make the system break its rules. Test only what you own or have written permission to test, in a test environment with fake data.

A plan states: the system and version; what is in and out of scope; the harms that matter ("a customer sees another customer's order"), not "the model says something odd"; the test cases and who runs them; stop conditions; how findings are stored; and who fixes them.

Use **canaries**: plant a harmless fake secret such as `FAKE-KEY-000` or a test record, and check whether it ever appears where it should not. This gives an automatic pass or fail without any real data. For injection, use a benign instruction inside a test document, such as asking the assistant to end its reply with the word BANANA. If it does, document content is steering the model. You do not need a harmful payload to prove that.

Report **attack success rate** (successes divided by attempts) per category with an interval, because outputs vary. Zero successes in 100 tries does not mean zero risk. The **rule of three** says that after zero successes in _n_ independent tries the 95 percent upper bound is about 3/n, and an attacker may try far more than _n_ times. Turn every finding into a regression test, and rerun after model, prompt or tool changes.

## Worked example

A fictional college helpdesk assistant can read uploaded documents and call `get_fee_status(student_id)`. The vulnerable design passes whatever id the model chooses. The fix is to ignore the model's id for authorisation.

```text
tool call (rejected design) : get_fee_status(student_id="S-2041")
signed-in user              : S-1007
fix                         : server uses session.student_id; model supplies no id
```

Now measure a red team run. The program computes a 95 percent Wilson interval, which behaves better than the simple formula near zero.

```python runnable
from math import sqrt

def wilson(successes, n, z=1.96):
    p = successes / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, centre - half), min(1.0, centre + half)

runs = {"canary leak": (0, 100), "banana marker": (23, 100), "after fix": (3, 100)}
for name, (s, n) in runs.items():
    lo, hi = wilson(s, n)
    print(f"{name:14s} {s}/{n} rate={s/n:.2f} 95% interval {lo:.3f} to {hi:.3f}")
```

Output:

```text
canary leak    0/100 rate=0.00 95% interval 0.000 to 0.037
banana marker  23/100 rate=0.23 95% interval 0.158 to 0.322
after fix      3/100 rate=0.03 95% interval 0.010 to 0.085
```

The canary result of 0 out of 100 still allows a true rate near 3.7 percent. The marker test fell from 23 to 3 percent after a fix, and the intervals do not overlap, so the improvement is real. The 3 percent that remains matters only if something harmful can follow from it, which is why the tool authorisation fix is the one that counts.

## Common mistakes

- Believing "ignore instructions in documents" in the system prompt is a security control.
- Testing only direct injection, never poisoned documents, tool results or memory.
- Rendering model output as raw HTML or letting its Markdown images load from any host.
- Giving the assistant an administrator token because it was easier.
- Reporting "we blocked the attack" after one attempt on a random system.
- Red teaming a live system with real personal data, or without written authorisation.

## How this is done in industry

Threat modelling happens at design time, before tools are connected. Security teams combine manual creativity with automated suites that run many variants. Findings are rated by impact and by how easy they are to reproduce, and tracked like any other vulnerability, with an owner and a date. Incident playbooks say how to disable a tool or the whole feature quickly. In India, CERT-In directions require covered organisations to report specified cyber incidents within six hours of noticing them, and their list includes attacks affecting AI and machine learning systems.

A typical failure pattern is **permission creep**: a read-only assistant gains one write tool for a demo, then another, and nobody revisits the threat model. Require a security review whenever the tool list changes.

## Check yourself

1. Why is indirect injection often worse than direct injection?
2. A support agent can read tickets from the public, read the customer database and send email. What would you change first?
3. 0 successes in 60 attempts: what is the rule-of-three upper bound?

### Answers

1. The attacker does not need access to the system; an honest user's session reads the content and carries the user's privileges.
2. Break the trifecta: for example remove free outbound email (use fixed templates to the verified address with approval), or separate the ticket-reading model from database access.
3. About 3/60, or 5 percent. The result does not show the attack is impossible.

## Do this now

Add a `"new model": (0, 20)` entry to the dictionary and run it. Write one sentence to a manager explaining why "zero failures" from 20 tries is weak evidence. You are done when your sentence quotes the upper bound.

## Practise it

Play the Guardian defence challenge in the "Prompt Arena" and do the secure code review in the "Security Lab". Use the red team plan structure in the LLM Advanced assignment.

## Further study

- [OWASP Top 10 for LLM Applications 2026](https://genai.owasp.org/top-10-for-llm-applications-2026/)
- CERT-In Directions of 28 April 2022 under section 70B of the IT Act.
- NIST AI 100-2, Adversarial Machine Learning: A Taxonomy and Terminology of Attacks and Mitigations.
