---

id: llm-a-08
title: LLMOps in production
minutes: 90
prerequisites:

- HTTP services, logs and deployments
- LLM evaluation sets

outcomes:

- Design tracing for an LLM request without collecting more data than needed
- Configure versioned prompt and model releases with canary and rollback
- Calculate drift and canary signals and judge whether they are significant
- Write an incident response for an LLM failure

---

## Core explanation

### Tracing and observability

One user question may cause a rewrite, a search, a rerank, three model calls and two tools. A **trace** is the tree of these steps for one request; each step is a **span** with a start, duration, status and attributes. Without it you cannot say why an answer was slow or wrong.

Record per model call: the requested and the actual model version, prompt template identifier and version, input, output and cached tokens, time to first token, total latency, finish reason, retrieved document ids, tool names and outcomes, and the user's feedback linked to the trace. OpenTelemetry has **GenAI semantic conventions** such as `gen_ai.usage.input_tokens`; as of December 2026 they are marked Development, so pin the version you use.

Content is sensitive. Prompts and answers can hold personal data and secrets. Default to storing identifiers and sizes; store text only with a stated purpose, redaction, restricted access and short retention. Metrics should show cost per request and per tenant, error rate, latency percentiles, refusal rate, fallback rate and quality samples. HTTP 200 does not mean the answer was good.

### Prompt and model registry, canary releases

A prompt is code. A **registry** stores each prompt, tool schema, retrieval setting and model identifier as an immutable version, with its evaluation results and who approved it. A release is a **bundle** of all of them, because a prompt tuned for one model may fail on another. Pin dated model snapshots where the provider offers them, and note the retirement date.

Release path:

1. Offline evaluation on the golden set, including safety cases.
2. **Shadow**: send copies of real traffic to the new version without showing its answers or running its write actions.
3. **Canary**: a small share of users, compared with the rest on the same days.
4. Widen in steps with automatic rollback rules.

Route by a stable hash of the user id, so one person does not flip between versions. Decide the guard metrics and thresholds before you look. A small canary detects only big changes: for a success rate near _p_, the standard error of a difference between two groups of sizes n1 and n2 is `sqrt(p(1-p)(1/n1 + 1/n2))`. A difference below about twice that is within noise.

### Drift and incident handling

**Drift** means behaviour or inputs change after release:

| Type            | Example                       | Signal                                 |
| --------------- | ----------------------------- | -------------------------------------- |
| Input drift     | New product, new language mix | Distribution of topics or lengths      |
| Knowledge drift | Policy changed, index stale   | Document age, new unanswered questions |
| Model drift     | Provider updates an alias     | Scores on a fixed probe set            |
| Behaviour drift | Users learn tricks            | Refusal and safety flag rates          |

A simple measure for a categorical mix is the **population stability index**: `PSI = sum((current - baseline) * ln(current / baseline))` over categories. A common rule of thumb treats under 0.1 as little change and above 0.25 as large, but these are conventions, not laws. A drift signal says "look", not "the model is worse".

An **incident** for an LLM system includes a data leak, a harmful or false answer acted on, a runaway bill, or an unsafe tool action. The playbook: detect, name an incident lead, **contain** (feature flag off, remove a tool, roll back the bundle, switch to a fallback or a human), preserve traces, assess who was affected, notify as law requires (CERT-In's six-hour reporting for covered cyber incidents, and DPDP breach duties as they take effect), fix, add a regression case and write a blameless review.

## Worked example

A fictional bank's assistant routes questions by topic. The baseline mix was 50 percent accounts, 30 percent cards and 20 percent loans. This week it is 30, 30 and 40. A canary of 400 requests resolved 332; the control of 4,000 resolved 3,480.

```python runnable
from math import log, sqrt

base = {"accounts": 0.5, "cards": 0.3, "loans": 0.2}
now = {"accounts": 0.3, "cards": 0.3, "loans": 0.4}
psi = sum((now[k] - base[k]) * log(now[k] / base[k]) for k in base)
print(f"PSI={psi:.3f}")

c_ok, c_n, k_ok, k_n = 3480, 4000, 332, 400
p1, p2 = c_ok / c_n, k_ok / k_n
pool = (c_ok + k_ok) / (c_n + k_n)
se = sqrt(pool * (1 - pool) * (1 / c_n + 1 / k_n))
print(f"control={p1:.3f} canary={p2:.3f} diff={p2 - p1:+.3f}")
print(f"standard error={se:.4f} z={(p2 - p1) / se:.2f}")
```

Output:

```text
PSI=0.241
control=0.870 canary=0.830 diff=-0.040
standard error=0.0178 z=-2.24
```

PSI of about 0.24 is a large shift towards loan questions, near the conventional 0.25 line, so check that the loan documents and tests are adequate. The canary is 4.0 points worse with z about -2.24, unlikely to be noise at the usual 5 percent level. Stop the rollout and read the failing traces, split by topic, since a loan-heavy canary could also explain part of the gap. Compare like with like: the same days, the same topic mix and the same measure of "resolved", decided before the release.

A span from a fictional trace:

```json
{
  "span": "chat",
  "gen_ai.request.model": "assistant-large-2026-09-01",
  "prompt.version": "triage@14",
  "gen_ai.usage.input_tokens": 3812,
  "gen_ai.usage.output_tokens": 241,
  "ttft_ms": 640,
  "finish_reason": "stop",
  "retrieved_ids": ["LOAN-7", "LOAN-9"]
}
```

How many requests does a canary need? Rearrange the standard error. With a success rate near 0.85, two equal groups and a wish to see a 2 point drop at about two standard errors, the standard error must be 0.01, so each group needs `0.85 * 0.15 * 2 / 0.01^2`, which is 2,550 requests. To see a 1 point drop you need four times as many. If your traffic cannot supply that in a few days, say so, and lean on offline evaluation and manual review of canary traces instead of claiming a statistical result.

## Common mistakes

- Editing a prompt directly in production with no version.
- Using a floating model alias and learning about the change from users.
- Logging every prompt forever "for debugging".
- Declaring a canary successful from 30 requests.
- Having rollback for code but not for prompts or the vector index.
- Alerting only on server errors while quality degrades silently.

## How this is done in industry

Application teams own the prompts and evaluation sets; a platform team often runs the gateway that handles keys, routing, rate limits, budgets, fallbacks and tracing. Releases go through the same review as code. Each week someone samples real conversations, labels them and adds failures to the golden set.

A typical failure pattern is the **fallback that was never tested**: the main provider fails, traffic moves to a second model with a different tool format, and every tool call fails. Exercise the fallback regularly, and decide in advance when a plain "service unavailable, here is the phone number" is safer than a weaker model.

## Check yourself

1. Why route canary traffic by user hash?
2. Your PSI jumps but quality scores are unchanged. What now?
3. The assistant sent wrong repayment figures to some customers. What are your first two actions?

### Answers

1. Each user sees one consistent version, and sessions are not split, which keeps experience and measurement clean.
2. Investigate which categories changed and whether the evaluation set still represents traffic. The old score may be measuring yesterday's questions.
3. Contain (disable the feature or the calculation path, or roll back), then preserve traces and find who was affected. Cause analysis follows.

## Do this now

Change the canary to 83 successes of 100 and rerun. Explain why a rate difference of the same size no longer gives a significant z. You are done when you can state the effect of sample size on the standard error.

## Practise it

Add a release and rollback plan with guard metrics to the LLM Advanced assignment.

## Further study

- OpenTelemetry semantic conventions for generative AI.
- Google, Site Reliability Engineering, chapters on incident management and postmortem culture.
- NIST AI Risk Management Framework, AI RMF 1.0.
