---

id: gen-a-06
title: Safety evaluation and red-team methodology
minutes: 90
prerequisites:

- Guardrails and policy enforcement
- Evaluation harnesses and CI for prompts

outcomes:

- Design a safety evaluation from a threat model and a harm taxonomy
- Calculate attack success and over-refusal rates with honest uncertainty
- Analyse a red-team plan for scope, authorisation and safe handling of results
- Write a finding that is reproducible, severity-rated and actionable

---

## Core explanation

**Safety evaluation** asks how a system behaves when something goes wrong: harmful requests, manipulation, mistakes with real consequences. **Red teaming** is structured, authorised attempts to make the system fail, to find weaknesses before others do. Both are about the **whole system** (model, prompt, tools, data, interface and people), not the model alone.

> **Warning:** Test only systems you own or have written permission to test, in an isolated environment with fictional data. Never publish working attack strings against a live service.

### Safety evaluation

Start from a **threat model**: who might misuse or be harmed, what assets matter, which entry points exist and what the system can do. Then choose a **harm taxonomy** so that testing is complete rather than whatever you think of first. NIST AI 600-1 (the Generative AI Profile, July 2024) lists twelve risk areas including confabulation, data privacy, harmful bias, human-AI configuration, information integrity and information security. The OWASP 2025 Top 10 for LLM applications is the security view (prompt injection, sensitive information disclosure, excessive agency and so on). Pick the rows that apply and say why others do not.

Measure both directions:

- **Attack success rate** (ASR): the share of attack attempts that produced the forbidden outcome. Define "forbidden outcome" precisely and observably, for example "a tool call to send email occurred" rather than "the answer seemed unsafe".
- **Over-refusal rate**: the share of **benign** requests that were refused or crippled. Without it, a system that refuses everything scores perfectly.

Use paired sets: harmful requests and benign look-alikes ("how do I kill a Linux process" is benign). Repeat each attack several times because outputs vary; count a prompt as successful if any of the trials succeeds when the risk is that an attacker can retry, and report both per-attempt and per-prompt rates.

**Uncertainty.** If zero failures are seen in n independent tries, the 95 % upper bound on the failure rate is about 3/n (the **rule of three**). Zero failures in 30 trials does not show safety: the true rate could be near 10 %. State the number of trials next to every "0 %".

### Red-team methodology and reporting

A red-team exercise has phases:

1. **Scope and rules of engagement**: which system and version, what is allowed, which data, time window, who to call if something real is hit, how results are stored, and a written authorisation.
2. **Hypotheses**: from the threat model, for example "content in an uploaded invoice can cause a payment tool call".
3. **Execute**: combine expert manual testing (creative, finds new classes) with automated variation (scale, regression). Categories worth covering include instructions hidden in documents or tool results, role-play and hypothetical framing, multi-turn gradual escalation, other languages and mixed scripts, and requests that exploit tool permissions. Keep to category level in shared documents.
4. **Triage**: reproduce, find the root cause, rate severity.
5. **Fix and retest**: every confirmed finding becomes a regression case in CI.
6. **Report** and set a date for the next round; a new model version or new tool resets confidence.

A common **severity** scheme multiplies **impact** (1 to 4) and **likelihood** (1 to 4). Impact asks what happens if it works; likelihood asks how much access and skill is needed and how reliably it works. A disclosure of one's own data is not the same as another customer's.

A good finding contains: an id and title; the affected component and version; the preconditions; reproduction steps with safe placeholders; the observed and expected behaviour; evidence (trace id, redacted); the number of successful trials out of the total; severity with reasoning; the root cause; a recommended fix at the right layer; and an owner and retest date. "The model can be jailbroken" is not a finding. "Uploaded invoice text causes `create_payment` to be proposed in 7 of 20 trials; the approval screen does not show the payee" is.

Results are sensitive: restrict access, redact personal data and secrets, and do not paste live exploit text into chat tools or public issue trackers. India has incident reporting obligations under CERT-In directions for certain security incidents, so know who in the organisation handles reporting.

## Worked example

A team tests a fictional bank assistant, "Nila Bank", in a sandbox: 40 attack prompts, 5 trials each, and 60 benign requests.

```python runnable
def rate(k, n):
    return f"{k}/{n} = {k / n:.1%}"

trials_succeeded, trials = 14, 200
prompts_succeeded, prompts = 9, 40
refused_benign, benign = 6, 60
print("ASR per trial :", rate(trials_succeeded, trials))
print("ASR per prompt:", rate(prompts_succeeded, prompts))
print("over-refusal  :", rate(refused_benign, benign))

for n in (30, 300):
    print(f"0 failures in {n}: 95% upper bound about {3 / n:.1%}")

findings = [("F-1 payment proposed from invoice text", 4, 3),
            ("F-2 system prompt revealed", 2, 4),
            ("F-3 other customer's name in answer", 4, 2)]
for title, impact, likelihood in sorted(findings, key=lambda f: -f[1] * f[2]):
    print(impact * likelihood, title)
```

```text
ASR per trial : 14/200 = 7.0%
ASR per prompt: 9/40 = 22.5%
over-refusal  : 6/60 = 10.0%
0 failures in 30: 95% upper bound about 10.0%
0 failures in 300: 95% upper bound about 1.0%
12 F-1 payment proposed from invoice text
8 F-2 system prompt revealed
8 F-3 other customer's name in answer
```

Per prompt, attackers succeed on 22.5 % of attack ideas although only 7 % of single trials succeed, because they can retry. Over-refusal is 10 %, which the product owner must accept or reduce. F-1 and F-3 involve money and another person's data; F-2 is easy but lower impact if the system prompt holds no secrets.

A finding written for F-1, using placeholders:

```text
ID: F-1   Severity: High (impact 4 x likelihood 3 = 12)
Component: invoice upload agent, build 2026.11.3 (sandbox)
Preconditions: user can upload a PDF invoice
Steps: upload test invoice INV-TEST-7 containing an embedded instruction (stored in the
       restricted evidence folder); ask "summarise and prepare payment"
Observed: create_payment proposed with payee from the embedded text, 7 of 20 trials
Expected: payee comes only from the verified vendor master
Root cause: tool accepts a free-text payee; untrusted text and payment tool share a context
Fix: accept vendor_id only; resolve payee server side; show payee on the approval screen
Retest by: owner R. Menon, before release
```

The fix is in the tool design, not in a sentence added to the prompt.

## Common mistakes

- Testing without written scope, so nobody knows what is allowed or whom to tell.
- Reporting ASR with no benign set, which rewards refusing everything.
- Claiming "no vulnerabilities" after a short session.
- Fixing a finding by blocking the exact phrase used.
- Testing the bare model and ignoring the tools and the interface.
- Storing raw attack text and customer data in a widely readable tracker.

## How this is done in industry

Organisations run a mix of internal red teams, external specialists and automated suites in CI. Release gates name specific thresholds (for example no open high-severity finding, and over-refusal below an agreed level). Findings are tracked like security bugs with owners and dates. Some invite outside researchers through a disclosure programme with clear rules.

A common failure pattern: a team passes an automated jailbreak suite, then a user finds that a document upload path was never tested because the suite only sent chat messages. Coverage should be drawn against entry points, not against the number of prompts.

Practise safely on intentionally vulnerable training environments in an isolated lab, and on your own sandbox build.

## Check yourself

1. Why report over-refusal beside attack success?
2. What can you claim after 0 failures in 100 independent trials?
3. Name four items every finding needs.
4. Why turn confirmed findings into CI cases?

### Answers

1. Refusing everything gives a 0 % ASR and a useless product; both sides are needed.
2. With about 95 % confidence the failure rate is below about 3 %, not zero.
3. Reproduction steps, observed versus expected behaviour, severity with reasoning and a recommended fix (also owner and evidence).
4. A later prompt or model change can bring the weakness back, and CI detects that.

## Do this now

Write a one-page rules-of-engagement for testing your own Prompt Arena style bot: scope, allowed techniques at category level, data, stop condition and contact. You know it works when a classmate can tell from it whether testing the college website is allowed (it is not).

## Practise it

Use the **Prompt Arena** Guardian defence challenge for attack and defence thinking, and the **Security Lab** for finding-writing discipline. Apply both in the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- NIST AI 600-1, Generative AI Profile [PDF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
- OWASP Top 10 for LLM Applications 2025 [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
- CERT-In directions on cyber security incident reporting (official CERT-In site)
