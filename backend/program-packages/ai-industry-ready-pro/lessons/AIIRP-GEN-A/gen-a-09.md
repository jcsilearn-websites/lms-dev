---

id: gen-a-09
title: Deploying open models
minutes: 90
prerequisites:

- Productising generative AI
- Basic Linux command line

outcomes:

- Compare hosted APIs with self-hosted open-weight models on cost, control and risk
- Calculate GPU memory for weights and the key-value cache
- Explain batching, quantisation and paged attention and their trade-offs
- Design a safe serving setup with evaluation, monitoring and licence checks

---

## Core explanation

### Open-model deployment overview

An **open-weight** model publishes its trained parameters so you can run it yourself. That is not the same as open source: the training data and code may not be published, and the **licence** may restrict use. As of December 2026 families from several publishers are available, under terms that range from permissive licences such as Apache 2.0 (for example OpenAI's gpt-oss models) to custom community licences with conditions such as attribution or user-count limits (Meta's Llama licence is of this kind). Licences differ between versions of one family, so read the licence of the exact model file you ship.

**Why self-host:** data stays in your network (useful for regulated or sensitive data), predictable latency under your control, the ability to fine-tune and pin a version, and cost advantages at high steady load. **Why not:** you own GPUs, scaling, patching, security, evaluation and on-call; capability may trail the best hosted models for your task; idle hardware still costs money. A **managed** open-model endpoint is the middle road.

**Memory arithmetic.** Weights need about parameters times bytes per parameter. At 16 bits (2 bytes) an 8 billion parameter model needs about 16 GB; at 4 bits about 4 GB plus overhead. **Quantisation** stores weights in fewer bits (for example 8 or 4). It saves memory and can raise speed, and it can lower quality, unevenly across tasks and languages, so re-run your evaluation after quantising.

During generation the server keeps the **key-value (KV) cache**: the attention keys and values for all previous tokens. Per token it takes `2 x layers x kv_heads x head_dim x bytes` (the 2 is for key and value). Multiply by context length and by concurrent requests. For long contexts and many users the cache, not the weights, limits capacity.

**Serving efficiency:**

- **Continuous batching** adds and removes requests from a running batch at every step instead of waiting for the slowest one, raising GPU use.
- **Paged attention**, introduced with the vLLM engine, stores the cache in fixed-size blocks like virtual memory pages. The paper reports that earlier systems used only about 20 to 38 % of reserved cache memory for actual token states.
- **Prefix caching** reuses the cache for a shared system prompt.
- **Speculative decoding** uses a small model to draft tokens that the large model verifies.

Two metrics pull against each other: **throughput** (tokens per second across all users) and **per-user latency**. Bigger batches raise the first and can hurt the second. Choose limits from your latency target.

Several servers offer an **OpenAI-compatible** HTTP interface, so client code changes little. With vLLM you start one with a command such as:

```sh docs
vllm serve example-org/example-model --api-key FAKE-KEY-000 --max-model-len 8192
```

Then send requests to `/v1/chat/completions` on the server. Do not expose such a server directly to the internet: put it behind a gateway with authentication, TLS, rate limits and logging. Treat model files as **supply chain** inputs: download from the publisher, verify checksums, prefer weight formats that cannot execute code on load, and pin versions.

> **Warning:** A "compatible" API does not mean the model behaves the same. Prompt format, tool calling quality, refusal behaviour and output length differ. Evaluate before switching.

| Choice         | Hosted API          | Self-hosted open model |
| -------------- | ------------------- | ---------------------- |
| Start-up time  | Hours               | Days to weeks          |
| Cost shape     | Per token           | Per GPU hour           |
| Data path      | Leaves your network | Stays inside           |
| Upgrades       | Provider decides    | You decide             |
| Safety filters | Often included      | You build them         |

## Worked example

A hypothetical 8B model: 32 layers, 8 KV heads, head dimension 128, 16-bit cache, context 8,000 tokens, 32 concurrent requests.

```python runnable
def kv_gb(layers, kv_heads, head_dim, bytes_each, tokens, users):
    per_token = 2 * layers * kv_heads * head_dim * bytes_each
    return per_token, per_token * tokens * users / 1e9

weights_gb = {bits: 8e9 * bits / 8 / 1e9 for bits in (16, 8, 4)}
per_token, cache = kv_gb(32, 8, 128, 2, 8000, 32)
print("weights GB:", weights_gb)
print(f"KV bytes per token: {per_token}  cache for 32x8000: {cache:.1f} GB")
print(f"total at 16-bit: {weights_gb[16] + cache:.1f} GB")
```

```text
weights GB: {16: 16.0, 8: 8.0, 4: 4.0}
KV bytes per token: 131072  cache for 32x8000: 33.6 GB
total at 16-bit: 49.6 GB
```

The cache (about 33.6 GB) is twice the weights. Quantising only the weights to 4 bits would not make 32 users with 8,000-token contexts fit on a 24 GB card: the cache alone does not. The options are shorter contexts, fewer concurrent requests, a quantised cache if supported, or more GPUs.

Break-even against a hosted API, with made-up numbers: one GPU server costs 180 units per hour, runs all month (730 hours), plus 40,000 units a month of engineering time. The hosted price blends to 0.40 units per 1,000 tokens. One server sustains 1,500 tokens per second at the target latency.

```python runnable
FIXED = 180 * 730 + 40000
API_PER_1K = 0.40
capacity = 1500 * 3600 * 730           # tokens per month at 100 percent use
breakeven = FIXED / API_PER_1K * 1000  # tokens per month
print(f"fixed per month: {FIXED:,}")
print(f"break-even tokens: {breakeven / 1e6:,.0f} million")
print(f"utilisation needed: {breakeven / capacity:.1%}")
for load in (200e6, 1000e6):
    print(f"{load / 1e6:,.0f}M tokens: api={load / 1000 * API_PER_1K:,.0f} self={FIXED:,}")
```

```text
fixed per month: 171,400
break-even tokens: 428 million
utilisation needed: 10.9%
200M tokens: api=80,000 self=171,400
1,000M tokens: api=400,000 self=171,400
```

At 200 million tokens a month the API is far cheaper; at 1,000 million self-hosting wins if one server can carry the peak. Average utilisation is not peak: traffic that arrives mainly in office hours may need a second server, which doubles the fixed cost. Redo the sums with your peak rate.

## Common mistakes

- Counting weight memory and forgetting the KV cache.
- Assuming a permissive family name means every model in it has the same licence.
- Using a quantised model without re-evaluating on your own tasks and languages.
- Exposing a model server to the internet without authentication.
- Sizing for average load and failing at the exam-results or sale-day peak.
- Loading unverified model files from an unknown re-uploader.

## How this is done in industry

Teams containerise the server, pin the model by checksum, keep an evaluation gate before any change of weights, quantisation or engine version, and monitor GPU memory, queue length, TTFT, tokens per second and error rates. Autoscaling is slower than for web servers because loading weights takes time, so keep warm capacity. A common design routes sensitive or bulk traffic to the self-hosted model and hard requests to a hosted one, with the routing decision made by policy code.

A failure pattern: a team benchmarks one request at a time, plans capacity from that figure, and at real concurrency the cache fills, requests queue and latency explodes. Load test with realistic prompt lengths and arrival patterns.

Security duties move to you: patch the server, restrict who can load models and protect logs, which may contain user text.

## Check yourself

1. What does "open-weight" not guarantee?
2. Why can the KV cache exceed the size of the weights?
3. What does continuous batching change?
4. Why is break-even utilisation not enough to choose self-hosting?

### Answers

1. Open training data or code, or an unrestricted licence.
2. It grows with context length times concurrent requests and layers, independent of the parameter count.
3. Requests join and leave the batch at each step, so the GPU is not held idle by the longest one.
4. Peaks, latency targets, staffing, security and quality on your tasks also decide.

## Do this now

Change the context to 2,000 tokens in the first program and find how many concurrent users fit with 16-bit weights on a 48 GB server, leaving 4 GB of headroom. You know it works when your answer times the per-user cache plus 16 GB stays at or below 44 GB and one more user does not.

## Practise it

Compare outputs of settings in the **LLM Lab** Sampling Lab, and include a deployment option table in the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- Kwon and others, "Efficient Memory Management for Large Language Model Serving with PagedAttention" [arXiv](https://arxiv.org/abs/2309.06180)
- vLLM documentation, online serving [docs](https://docs.vllm.ai/en/latest/serving/online_serving/)
- OpenAI gpt-oss model card [Hugging Face](https://huggingface.co/openai/gpt-oss-20b)
- OWASP Top 10 for LLM Applications 2025, entry LLM03 Supply Chain [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
