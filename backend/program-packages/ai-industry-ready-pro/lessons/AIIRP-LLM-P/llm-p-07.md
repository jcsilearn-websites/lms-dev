---

id: llm-p-07
title: "Cost, latency and caching engineering"
minutes: 75
prerequisites:

- Token-based cost
- Calling an LLM API

outcomes:

- Calculate a token budget for a request and for a month
- Compare prompt caching with response caching and their risks
- Apply batching to work that does not need an immediate answer
- Design a model routing policy that is checked against quality

---

## Core explanation

### Token budgets

A **token budget** states, for each request type, how many tokens each part may use and what happens when it is exceeded.

| Part                 | Typical control                             |
| -------------------- | ------------------------------------------- |
| System instructions  | Keep short; remove duplicated rules         |
| Retrieved passages   | Limit k and chunk size                      |
| Conversation history | Keep recent turns, summarise older ones     |
| Output               | `max_tokens` and a clear length instruction |

Output tokens are usually priced higher than input tokens, and generating them takes time. Long chats grow because the history is sent again every turn, so cost per turn rises even though the user types little.

**Latency** has two useful measures: **time to first token** (what the user feels with streaming) and total time. Report percentiles (p50, p95), not only the mean, since a few slow requests dominate complaints. Set timeouts and a per-user and per-organisation cap so that a loop or an abuser cannot spend without limit.

### Prompt caching and response caching

**Prompt caching** is done by the model provider: the processing of an unchanged prefix of the prompt is reused. Providers differ. In Anthropic's API, as documented in December 2026, matching is on an exact prefix in the order tools, system, messages; a cache entry lasts 5 minutes by default (refreshed on use, with a 1-hour option); writing costs more than normal input and reading costs far less. The lesson from the prefix rule applies widely: **put stable content first and changing content last**. A timestamp at the top of the system prompt destroys every hit.

**Response caching** is done by you: store the answer for a request and return it without calling the model. The key must include everything that affects the answer: model, prompt version, retrieved document versions, parameters and, where answers differ by user or tenant, that identity. Missing identity in the key can show one customer's data to another. Set an expiry so answers do not outlive the facts.

A **semantic cache** returns a stored answer for a _similar_ question. It saves more but risks wrong hits ("fee for 2025" vs "fee for 2026"), so measure false hits and avoid it where precision matters.

### Batching and model routing

A **batch API** accepts many requests to be processed later. Anthropic documents a 50 percent discount for its Message Batches API, with most batches finishing within an hour and a 24-hour expiry (as of December 2026); results can come back in any order, so match them by your own ID. Use batching for nightly classification, evaluation runs and backfills, not for chat.

**Model routing** sends each request to a model suited to it: a small model for easy classification, a larger one for hard reasoning. The router can be rules (task type, length), a small classifier or a **cascade**: try the cheap model, check the result (validator or confidence rule), and escalate if it fails. Every routing rule needs evaluation per route: a router that sends hard cases to the weak model saves money and loses users.

Optimise in a fixed order and measure after each step. First record tokens, latency and failures per request type. Then remove text the model does not need, then cache what repeats, then try a smaller model on the requests that are easy to check. Compare quality on the same evaluation set before and after every change. A saving that lowers answer quality on a common request is a defect with a lower invoice, so decide beforehand how much quality loss, if any, the product can accept.

## Worked example

A fictional help desk, SahayataDesk, handles 100,000 requests a month. Each request has 3,000 stable tokens (instructions and policy summary), 1,000 changing tokens and 300 output tokens. Assume made-up prices: input 2, cache read 0.2, cache write 2.5 and output 8 units per million tokens; the large model costs these, the small model one tenth.

```python runnable
M = 1_000_000
IN, READ, WRITE, OUT = 2.0 / M, 0.2 / M, 2.5 / M, 8.0 / M
N, stable, changing, output = 100_000, 3_000, 1_000, 300

plain = N * ((stable + changing) * IN + output * OUT)

hit_rate = 0.9     # share of requests that find the stable prefix cached
cached = N * (
    hit_rate * stable * READ
    + (1 - hit_rate) * stable * WRITE
    + changing * IN
    + output * OUT
)

small = 0.1 * cached                    # small model, same token mix
routed = 0.8 * small + 0.2 * cached     # 80% easy, 20% hard

for name, value in [("no caching", plain), ("prefix caching", cached), ("caching + routing", routed)]:
    print(f"{name:18s} {value:9,.1f} units")
print(f"saving overall: {100 * (1 - routed / plain):.1f}%")
```

Output:

```text
no caching           1,040.0 units
prefix caching         569.0 units
caching + routing      159.3 units
saving overall: 84.7%
```

Caching cuts the stable part sharply. Routing then cuts further, but only if the small model really handles the easy 80 percent. Also note that if requests arrive too rarely for the cache to stay warm, the hit rate falls and the extra write cost can outweigh the saving. Calculate with your measured hit rate (the API's usage fields report cached tokens).

## Common mistakes

- Optimising cost before measuring quality, then not noticing the drop.
- Putting dates, user names or random IDs at the start of the prompt.
- A response cache key without user or document version.
- Using batch processing for interactive requests.
- Reporting only average latency.
- No spending cap and no alert.

## How this is done in industry

Teams record for every call the model, input, output and cached tokens, latency, route, and outcome, with no sensitive text in the log. Budgets and alerts exist per feature and per customer. Before a cheaper model replaces an expensive one, both run on the golden set.

A failure pattern: a retry loop or an agent stuck in repeated tool calls multiplies spend overnight. A hard daily cap and an alert on unusual request rates limit the damage.

## Check yourself

1. Why does a timestamp at the start of the system prompt break prompt caching?
2. What must a response cache key include when answers differ per user?
3. When is a batch API unsuitable?
4. What is a cascade?

### Answers

1. Caching matches an exact prefix, so a changing first part means nothing after it can be reused.
2. The user or tenant identity (as well as model, prompt version and source versions).
3. When someone is waiting for the answer, since processing can take hours.
4. Trying a cheaper model first and escalating to a stronger one when a check fails.

## Do this now

In the code, change `hit_rate` to 0.0 and 0.5. It worked if you can state at which setting prefix caching costs more than no caching.

## Practise it

In the Sampling Lab, run the same prompt several times and record the token counts reported by the provider. Add a token budget table to the LLM Practitioner assignment.

## Further study

- Your provider's documentation on prompt caching, batch processing and rate limits.
- [Anthropic prompt caching documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
