---

id: gen-a-07
title: Productising generative AI
minutes: 90
prerequisites:

- Calling an LLM API and reading token usage
- Guardrails and policy enforcement

outcomes:

- Calculate the cost and latency of an LLM request and find the dominant term
- Design a caching strategy and identify when a cached answer is unsafe
- Write retry, timeout and fallback logic with a circuit breaker
- Design user experience for slow, uncertain and failed responses

---

## Core explanation

A demo works once for its author. A product works for thousands of people, within a budget, when the provider is slow, and when the answer is wrong. This lesson is about that gap.

### Cost, latency and caching engineering

Providers usually bill **input** and **output** tokens at different rates, often with a lower rate for **cached input**. With made-up prices of p_in, p_cache and p_out units per 1,000 tokens, one request costs `(fresh_in x p_in + cached_in x p_cache + out x p_out) / 1000`. Multiply by requests per day. Then find the biggest term before optimising: for chat with a long system prompt it is often input; for long generation it is output.

Latency has parts: network and queueing, **time to first token** (TTFT), which grows with input size and server load, and **generation time**, which is roughly output tokens divided by tokens per second. Track percentiles (p50, p95, p99), not averages; a few slow requests decide user trust. Streaming reduces perceived latency, not total time.

Levers, roughly in order of value:

1. Send less: trim context, load only needed tools, cap output.
2. Route: use a small model for easy requests and escalate hard ones (a **cascade**). The saving depends on the escalation rate, so measure quality per route.
3. Parallelise independent calls.
4. Use batch processing for offline work where the provider offers it.
5. Cache.

Three different caches are often confused.

| Cache                 | What is reused                      | Risk         |
| --------------------- | ----------------------------------- | ------------ |
| Provider prompt cache | Computation for an identical prefix | Low          |
| Exact response cache  | Answer for an identical key         | Stale answer |
| Semantic cache        | Answer for a similar question       | Wrong answer |

The prompt cache needs an identical prefix, so keep stable text first. An **exact cache** key must include everything that changes the answer: model, prompt version, parameters, the full input, and the **tenant or user** if data differs per user. A **semantic cache** returns a stored answer when a new question's embedding is close enough. "Can I cancel my order?" and "Can I not cancel my order?" are close in embedding space and differ in meaning, and "my balance" depends on who is asking. Use semantic caching only for public, stable, non-personal answers, with a high threshold, an expiry and a measured false-hit rate.

### Fallbacks, UX and failure design

Assume timeouts, rate limits (HTTP 429), server errors, malformed output, safety refusals and slow brownouts.

- **Timeouts** on connect and on total time, plus a limit for the gap between streamed tokens.
- **Retries** only for errors that can succeed later (429, 5xx, timeouts), with **exponential backoff and jitter**, honouring `Retry-After`, with a maximum. Retrying a 400 wastes money. Retries of side effects need idempotency keys.
- **Circuit breaker**: after repeated failures, stop calling for a while, then test with one request.
- **Fallback chain**: another model or region, a cached or templated answer, a search result list, then a human. A fallback model needs its **own evaluation**; a prompt that works on one model may not on another.
- **Validation and repair**: if the output fails the schema, retry once with the error message, then fail cleanly.

**User experience** for a probabilistic system:

- Show progress and stream text; show tool activity in plain words ("Checking order O1").
- Offer **stop**, edit and retry, and keep the user's input when something fails.
- Show **sources** so claims can be checked; say when the system does not know.
- Preview actions before they happen and make them reversible where possible.
- Give an honest error: what failed, what was not done, and the next step. Never show a half-finished action as success.
- Collect feedback with the trace id, and make the path to a person obvious.

> **Key idea:** Design the failure screens first. They are the screens your users will remember.

## Worked example

Suppose a support assistant handles 20,000 requests per day with 6,000 input tokens (4,500 of them a stable prefix) and 400 output tokens. Made-up prices per 1,000 tokens: input 0.30, cached input 0.075, output 1.20 units. Assume the prefix is served from cache for 80 % of requests.

```python runnable
P_IN, P_CACHE, P_OUT = 0.30, 0.075, 1.20
REQ, PREFIX, FRESH, OUT = 20000, 4500, 1500, 400

def cost(hit_rate):
    cached = PREFIX * hit_rate
    fresh = FRESH + PREFIX * (1 - hit_rate)
    per_request = (fresh * P_IN + cached * P_CACHE + OUT * P_OUT) / 1000
    return per_request, per_request * REQ

for hit in (0.0, 0.8):
    one, day = cost(hit)
    print(f"hit={hit:.0%} per request={one:.3f} per day={day:,.0f}")

def latency(ttft_s, out_tokens, tps):
    return ttft_s + out_tokens / tps

print("p50 s:", latency(0.8, OUT, 80))
print("short answer 150 tokens:", round(latency(0.8, 150, 80), 3))
```

```text
hit=0% per request=2.280 per day=45,600
hit=80% per request=1.470 per day=29,400
p50 s: 5.8
short answer 150 tokens: 2.675
```

Prompt caching saves 810 units per 1,000 requests under these assumptions (from 2.280 to 1.470 per request). The generation part is 5 of the 5.8 seconds, so cutting output length helps latency far more than shrinking the input would. Check your provider's minimum cacheable length and write charges before assuming a saving.

Retry with backoff and a breaker, using a scripted fake provider so it runs offline:

```python runnable
import random
random.seed(1)

class Breaker:
    def __init__(self, limit=3):
        self.fails, self.limit = 0, limit
    @property
    def open(self):
        return self.fails >= self.limit

def call(responses, breaker, max_tries=3):
    if breaker.open:
        return "fallback: breaker open"
    for attempt in range(max_tries):
        status = responses.pop(0)
        if status == 200:
            breaker.fails = 0
            return "ok"
        if status not in (429, 500, 503):
            return f"fail: {status} is not retryable"
        breaker.fails += 1
        if breaker.open:
            return "fallback: breaker opened"
        delay = min(8, 2 ** attempt) * random.uniform(0.5, 1.0)
        print(f"  {status}: wait {delay:.2f}s")
    return "fallback: out of retries"

b = Breaker()
print(call([429, 200], b))
print(call([400], b))
print(call([503, 503, 503], b))
print(call([200], b))
```

```text
  429: wait 0.57s
ok
fail: 400 is not retryable
  503: wait 0.92s
  503: wait 1.76s
fallback: breaker opened
fallback: breaker open
```

The fourth call does not reach the provider because the breaker is open. A real breaker also moves to a **half-open** state after a cool-down to probe recovery.

## Common mistakes

- Caching by question text only, so one user receives another's answer.
- Retrying every error, including bad requests, and without jitter, causing a synchronised retry storm.
- Switching to an untested fallback model during an incident.
- Optimising input cost when output dominates, or the reverse, without measuring.
- Showing a spinner for 30 seconds with no way to stop.
- Counting streamed partial output as success when the stream ended with an error.

## How this is done in industry

Teams put an internal gateway between applications and providers: it holds keys, enforces per-tenant budgets and rate limits, records usage and cost per feature, applies retries and fallbacks and lets operators switch models by configuration. Dashboards show cost per successful task, p95 latency, error and refusal rates, and cache hit rate. A budget alert fires before the month ends.

A typical failure pattern: a provider slows down, every client retries three times, the retries multiply the load, queues fill and the whole product becomes unavailable although the provider was merely slow. Deadlines propagated from the user request, a retry budget and a breaker prevent this.

Reliability has a price. A second provider adds integration, evaluation and legal work; decide whether the outage cost justifies it.

## Check yourself

1. Which components must be part of an exact response cache key?
2. Why is semantic caching risky for account questions?
3. Which HTTP errors are worth retrying?
4. Output is 600 tokens at 60 tokens per second with TTFT 0.5 s. Estimate total time.

### Answers

1. Model, prompt version, parameters, full input, and tenant or user when answers differ between them.
2. The answer depends on who asks and on current data, and similar wording can have a different meaning.
3. 429, 5xx and timeouts, with backoff; not client errors such as 400.
4. 0.5 + 600/60 = 10.5 seconds.

## Do this now

Add a half-open state to the breaker: after a cool-down count, allow one probe and close on success. You know it works when a successful probe makes the next call return "ok".

## Practise it

Use the **LLM Lab** Sampling Lab to see how output settings change length and variability, then include cost and latency arithmetic in the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- OpenAI documentation, prompt caching guide [docs](https://developers.openai.com/api/docs/guides/prompt-caching)
- OWASP Top 10 for LLM Applications 2025, entry LLM10 Unbounded Consumption [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
