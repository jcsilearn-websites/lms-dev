---

id: llm-f-03
title: Transformers and attention
minutes: 60
prerequisites:

- Embeddings and similarity
- Matrix multiplication

outcomes:

- Calculate attention weights and output for a small example
- Explain the roles of queries, keys, values and multiple heads
- Describe the parts of a transformer block and why positions are needed
- Analyse how the context window limits what a model can use

---

## Core explanation

### Self-attention and scaled dot-product attention with a worked example

The **transformer** architecture was introduced in the 2017 paper "Attention Is All You Need". Its key operation, **self-attention**, lets every token gather information from other tokens. In "The trophy did not fit in the suitcase because it was too big", the model needs to connect "it" with "trophy". Attention is how such a connection can be made.

Each token vector is turned into three new vectors by multiplying with learned weight matrices:

- the **query (Q)**: what this token is looking for;
- the **key (K)**: what this token offers to others;
- the **value (V)**: the content that is passed on if this token is chosen.

For one query, the model takes its dot product with every key, divides by the square root of the key length d_k, applies **softmax** (turns scores into positive weights summing to 1) and returns the weighted sum of the values. In matrix form: `Attention(Q, K, V) = softmax(QK^T / sqrt(d_k)) V`.

The division by sqrt(d_k) matters because dot products of long vectors tend to be large, which makes softmax put almost all weight on one item and leaves very small gradients during training.

In a text-generating model the attention is **causal** (masked): a token may attend only to itself and earlier tokens, so the model cannot peek at the token it is trying to predict.

### Multi-head attention, positions and the transformer block

One attention operation can express only one weighting of the other tokens at a time. **Multi-head attention** runs several smaller attention operations in parallel, each with its own Q, K and V matrices, then concatenates the results and applies one more matrix. One head might follow grammar links and another repeated names, although heads do not come with labels and many have no clear role.

Attention by itself ignores order: if you shuffle the other tokens (with no mask), a token receives the same weighted sum. So models add **position information**, either added to the embeddings (the original paper used sine and cosine patterns; others learn position vectors) or built into the attention calculation, for example rotary position embeddings (RoPE).

A **transformer block** typically contains:

1. multi-head attention;
2. a **feed-forward network** applied to each token separately;
3. **residual connections** that add each sub-layer's input to its output, which helps training deep stacks;
4. **layer normalisation**, which keeps the numbers in a stable range.

A model stacks many such blocks. After the last one, a final layer converts each position into scores (**logits**) over the vocabulary. GPT-style models use only the decoder side with causal attention; the original paper also had an encoder for translation.

### The context window

The **context window** is the maximum number of tokens the model can take into account in one request, covering instructions, history, documents, the question and the output being generated. Some providers state input and output limits separately, so read the model's documentation.

Basic self-attention compares each token with every earlier one, so work grows roughly with the square of the length, and keeping past keys and values (the **KV cache**) uses memory that grows with length. Context windows have grown very large (some current models advertise about a million tokens, as of December 2026), but a large window is not free: you pay for the tokens, latency rises, and models can still miss details placed deep inside a long input. When a window is exceeded, the API returns an error or the application drops old content, depending on how it is written.

## Worked example

Three tokens have 2-number keys and values. Compute attention for the third token, whose query is [1, 1].

| Token | Key    | Value   |
| ----- | ------ | ------- |
| 1     | [1, 0] | [10, 0] |
| 2     | [0, 1] | [0, 10] |
| 3     | [1, 1] | [5, 5]  |

Raw scores (query dot key) are 1, 1 and 2. With d_k = 2, divide by 1.414 to get 0.707, 0.707 and 1.414. Softmax: e^0.707 = 2.028 (twice) and e^1.414 = 4.113, total 8.169. The weights are 0.248, 0.248 and 0.503 (they sum to 1 before rounding). The output is the weighted sum of values: the first number is 0.248 x 10 + 0.503 x 5 = 5.0 and the second is also 5.0.

```python runnable
import math

def softmax(xs):
    m = max(xs)
    e = [math.exp(x - m) for x in xs]
    return [v / sum(e) for v in e]

# three tokens, each with a 2-number key and value
keys = [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]]
values = [[10.0, 0.0], [0.0, 10.0], [5.0, 5.0]]
query = [1.0, 1.0]          # the query of the third token
d_k = len(query)

scores = [sum(q * k for q, k in zip(query, key)) / math.sqrt(d_k) for key in keys]
weights = softmax(scores)
output = [sum(w * v[i] for w, v in zip(weights, values)) for i in range(2)]

print("scaled scores", [round(s, 3) for s in scores])
print("weights      ", [round(w, 3) for w in weights])
print("output       ", [round(o, 3) for o in output])
```

Output:

```text
scaled scores [0.707, 0.707, 1.414]
weights       [0.248, 0.248, 0.503]
output        [5.0, 5.0]
```

The third token attends about half to itself and a quarter to each of the others, because its key matches its query best.

## Common mistakes

- Thinking attention weights are a faithful explanation of why the model answered. They are one internal signal among many.
- Forgetting the mask and letting a generator see future tokens during training.
- Believing the context window is long-term memory. It is only what is sent in this request.
- Confusing keys with values: keys are matched against, values are what gets mixed.

## How this is done in industry

Most engineers do not write transformers; they call or fine-tune them. They still need the mechanics to reason about cost and failure. Teams budget the window: so many tokens for instructions, history, retrieved passages and the reply. A typical failure pattern is **silent truncation**: the application cuts part of a long prompt, the instruction or key paragraph disappears, and the model answers confidently without it. Serving teams use KV caching, prompt caching and batching to control latency and cost.

## Check yourself

1. Why are scores divided by sqrt(d_k)?
2. What would go wrong if a model had no position information?
3. What is the purpose of the causal mask?
4. Name one cost risk and one quality risk of very long inputs.

### Answers

1. Large dot products would push softmax towards a single item and make gradients very small.
2. It would struggle to tell "dog bites man" from "man bites dog", because attention on its own does not know the order of tokens.
3. It stops a token from using later tokens, matching how text is generated left to right.
4. Cost and latency rise with tokens; quality can fall because details in a long input may be overlooked.

## Do this now

In the code, change the query to [2, 0] and predict which tokens get the most weight. Run it. You know it worked if you predicted that tokens 1 and 3 receive equal weights, larger than token 2, and can explain it from the scaled scores.

## Practise it

Use the module quiz. In your notes for the LLM and PaLM Foundation assignment, draw one transformer block and label the data that flows between its parts.

## Further study

- Vaswani and others, [Attention Is All You Need](https://arxiv.org/abs/1706.03762)
- Jay Alammar, "The Illustrated Transformer" (explanatory article)
