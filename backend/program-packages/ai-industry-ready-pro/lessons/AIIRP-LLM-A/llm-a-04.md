---

id: llm-a-04
title: Serving and scaling LLMs
minutes: 90
prerequisites:

- Transformer attention, keys and values
- Quantisation and weight size

outcomes:

- Compare static and continuous batching and their effect on latency and throughput
- Calculate the GPU memory needed for weights and KV cache
- Explain how the KV cache and speculative decoding reduce work
- Diagnose a serving bottleneck from its metrics

---

## Core explanation

### Batching and continuous batching

Generation has two phases. **Prefill** processes the whole prompt at once; it is mostly compute-bound. **Decode** produces one token per step per sequence; it reads the weights for each step and is usually limited by memory bandwidth. Since the weights are read once for the whole batch, decoding 32 sequences together costs far less than 32 times one sequence. Batching is where throughput comes from.

**Static batching** collects requests, runs them together and returns when the longest finishes. Short answers wait for long ones, and finished slots sit idle. **Continuous batching** (also called in-flight batching, described in the Orca system) schedules at the level of single steps: a finished sequence leaves at once and a waiting one joins. Long prefills can stall running decodes, so servers can split them into chunks.

The metrics that matter: **time to first token** (TTFT, mostly queueing plus prefill), **time per output token** (TPOT, decode speed seen by one user) and **throughput** (tokens per second for the whole server). Larger batches raise throughput and also raise TPOT. Choose the batch size from the latency target, not from the maximum that fits.

### KV cache and speculative decoding

Attention at step _t_ needs the keys and values of all earlier tokens. Recomputing them each time is wasteful, so they are stored: the **KV cache**. It grows by a fixed amount per token per sequence. Reserving the maximum length for every request wastes memory, and variable growth causes fragmentation. **PagedAttention**, introduced with vLLM, stores the cache in fixed-size blocks mapped like virtual memory pages. That also lets requests with the same prefix, such as a shared system prompt, share blocks (**prefix caching**). Put the stable text first and the user-specific text last, or the cache never matches. In a multi-tenant system, think about whether cache timing could reveal that another tenant sent the same prefix.

**Speculative decoding** uses a small **draft** model to propose _k_ tokens, which the large **target** model checks in one parallel pass. A token drawn from draft distribution _q_ is accepted with probability `min(1, p(x)/q(x))`, where _p_ is the target distribution; on rejection a replacement is drawn from the normalised positive part of `p - q`. With this rule the output follows the target distribution exactly. It is an exact speed-up in distribution, not an approximation.

If each draft token is accepted with probability _a_, independently, the expected number of tokens produced per target pass is `1 + a + ... + a^k`, which is `(1 - a^(k+1)) / (1 - a)`. At a = 0.8 and k = 4 that is 3.36. At a = 0.3 it is only 1.43, and the draft cost may exceed the saving. It helps latency most at low batch sizes.

### GPU memory arithmetic

GPU memory must hold weights, KV cache, activations and runtime overhead.

- **Weights** = parameters * bytes per parameter (2 for 16-bit, 0.5 for 4-bit).
- **KV per token** = 2 * layers * KV heads * head dimension * bytes per value. The 2 is for keys and values.

With **grouped-query attention** (GQA) several query heads share one KV head, which shrinks the cache. Sliding-window attention and compressed latent representations are other ways to shrink it. Reducing context length or storing the cache at lower precision helps too.

Decimal GB (1e9 bytes) and binary GiB (2^30 bytes) differ by about 7 percent. Keep one unit throughout.

When a model does not fit on one GPU, or one GPU is not enough, there are three splits. **Data parallelism** copies the model and divides requests. **Tensor parallelism** splits each layer across GPUs, which needs fast links. **Pipeline parallelism** gives each GPU a range of layers. Mixture-of-experts models add expert parallelism.

## Worked example

Take a model with 8 billion parameters, 32 layers, 32 query heads, 8 KV heads, head dimension 128, 16-bit weights and cache, on a 24 GiB GPU. Assume 90 percent is usable and 1 GiB goes to activations and runtime. These last two figures are assumptions; measure your own server.

```python runnable
GiB = 2**30
params, layers, heads, kv_heads, head_dim = 8e9, 32, 32, 8, 128

def kv_per_token(kv, value_bytes=2):
    return 2 * layers * kv * head_dim * value_bytes

weights = params * 2 / GiB
budget = 24 * 0.9 - 1 - weights
print(f"weights={weights:.2f} GiB, left for KV={budget:.2f} GiB")
for name, kv in (("GQA, 8 KV heads", kv_heads), ("no GQA, 32 KV heads", heads)):
    per = kv_per_token(kv)
    tokens = int(budget * GiB // per)
    print(f"{name}: {per // 1024} KiB/token, {tokens} tokens, "
          f"{tokens // 4096} sequences of 4096")

def expected(a, k):
    return (1 - a**(k + 1)) / (1 - a)

for a in (0.3, 0.8):
    print(f"accept={a}: {expected(a, 4):.2f} tokens per target pass")
```

Output:

```text
weights=14.90 GiB, left for KV=5.70 GiB
GQA, 8 KV heads: 128 KiB/token, 46684 tokens, 11 sequences of 4096
no GQA, 32 KV heads: 512 KiB/token, 11671 tokens, 2 sequences of 4096
accept=0.3: 1.43 tokens per target pass
accept=0.8: 3.36 tokens per target pass
```

The cache, not the weights, now decides how many users you serve: GQA gives four times as many cached tokens. If requests average 4,096 tokens of prompt plus output, about 11 run at once. The twelfth waits in a queue or the server preempts someone, that is, evicts a running sequence and redoes its work later.

A metric snapshot from a fictional serving dashboard:

```text
queue_depth=140  running=11  waiting=140
kv_cache_used=99%  preemptions_per_min=85
gpu_util=97%  ttft_p95=19.4s  tpot_p50=24ms
```

Per-token speed is healthy but requests wait a long time and are repeatedly evicted. The cause is KV capacity, not compute. Options: shorter context and output limits, 8-bit cache or weights, prefix caching, or another replica. A faster GPU with the same memory would change little.

## Common mistakes

- Sizing hardware from weights alone.
- Reading "GPU utilisation 97 percent" as efficient. It says the device was busy, not that its memory or compute units are well used.
- Setting the maximum context to the model's limit when typical requests are small, and reserving memory per sequence.
- Tuning throughput and forgetting TTFT, so batch jobs make chat users wait. Use separate queues or replicas.
- Autoscaling on CPU. Scale on queue depth, KV usage or waiting time, and remember that loading a model takes minutes.

## How this is done in industry

Open-source servers such as vLLM, TensorRT-LLM, SGLang and llama.cpp are common choices, or a managed API. Teams load-test with realistic prompt and output length distributions, because averages hide the long requests that fill the cache. They set admission limits and return a clear "busy, retry later" response instead of letting the queue grow without bound.

Build or buy is an arithmetic question: a self-hosted GPU costs the same when idle, so compare cost per million tokens at your real utilisation, not at the peak. A typical failure pattern is **preemption thrash**: traffic rises, the cache fills, sequences are evicted and recomputed, which adds load, which fills the cache again. Cap concurrency below that point.

## Check yourself

1. A model has 40 layers, 8 KV heads, head dimension 128 and a 16-bit cache. How much KV memory per token?
2. Why does continuous batching help when answer lengths vary widely?
3. Does speculative decoding change the quality of the output?

### Answers

1. 2 * 40 * 8 * 128 * 2 = 163,840 bytes, which is 160 KiB.
2. A finished slot is refilled immediately, so the batch stays full and short requests are not held until the longest one ends.
3. With the rejection sampling rule the output distribution equals the target model's, so quality is unchanged. Only speed and cost change.

## Do this now

Compute the token capacity twice more: with 8-bit weights (1 byte per parameter), and with an 8-bit cache (`value_bytes=1`) on 16-bit weights. Write which change gains more on this GPU. You are done when you have two token counts and one sentence.

## Practise it

Include this memory arithmetic, with your assumptions stated, in the LLM Advanced assignment.

## Further study

- [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180)
- [Fast Inference from Transformers via Speculative Decoding](https://arxiv.org/abs/2211.17192)
- Orca: A Distributed Serving System for Transformer-Based Generative Models (OSDI 2022).
