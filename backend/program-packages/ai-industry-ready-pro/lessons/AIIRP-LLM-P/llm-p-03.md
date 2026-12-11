---

id: llm-p-03
title: "RAG, fine-tuning, prompting or long context"
minutes: 75
prerequisites:

- RAG ingestion and retrieval
- Token-based API cost

outcomes:

- Compare prompting, long context, RAG and fine-tuning by what each one changes
- Analyse a use case and choose an approach with reasons
- Calculate the monthly token cost of long context and of RAG from stated prices
- Evaluate when fine-tuning is the wrong tool for a knowledge problem

---

## Core explanation

### A decision framework for RAG vs fine-tuning vs prompting vs long context

There are four common ways to make a model behave well on your task. They change different things.

| Approach     | What changes                    | Best for                                     | Weak at                  |
| ------------ | ------------------------------- | -------------------------------------------- | ------------------------ |
| Prompting    | Instructions and examples       | Format, tone, simple rules                   | Large or changing facts  |
| Long context | Whole documents in each request | Few documents, cross-reading                 | Cost, very large corpora |
| RAG          | Retrieved passages per request  | Large or changing knowledge, citations       | Retrieval errors         |
| Fine-tuning  | Model weights                   | Consistent behaviour, style, compact prompts | Adding fresh facts       |

Ask these questions in order:

1. **Does the model already know enough and only need clear instructions?** Try prompting first. It is the cheapest experiment.
2. **Is the missing thing knowledge?** If the facts are yours, change often or must be cited, use retrieval or long context. Weights are a poor database: after fine-tuning the model may recall a fact wrongly and cannot show where it came from.
3. **Is the knowledge small and stable enough to send every time?** A 20-page handbook can simply be placed in the prompt. A corpus of thousands of documents cannot.
4. **Is the missing thing behaviour?** If answers must follow a house style or an unusual output shape and prompting still fails on many cases, fine-tuning may help.

These combine. A support system can use a fine-tuned classifier to route tickets, RAG for policy facts and a prompt for tone.

Long context is not free of quality problems. Studies of long inputs ("Lost in the Middle", 2023) found that models used information best at the start or end of the context and worse in the middle. Current models are better than those tested, but you should still measure on your own documents.

> **Key idea:** Fix knowledge problems with retrieval or context. Fix behaviour problems with prompting first, fine-tuning second.

### Comparing the cost of each option

Cost has parts that grow with traffic (tokens per request) and parts that do not (building and maintaining an index, collecting training data, training runs, engineering time, evaluation). Compare all of them.

Per request, `cost = input tokens * input price + output tokens * output price`. Long context pays for the whole corpus on every request. Prompt caching (see the cost lesson) reduces this when the same prefix repeats, but the first request and any change still pay the full rate.

Latency matters too. Longer inputs take longer to process, and retrieval adds a search step. Fine-tuning adds a one-time cost and a recurring one: when the base model is retired or updated, you must retrain and re-evaluate.

Availability of hosted fine-tuning also changes. As of December 2026, OpenAI is winding down self-serve fine-tuning: its deprecation page says no organisation can create new self-serve fine-tuning jobs from 15 December 2026, while existing fine-tuned models can be used until their base model is retired. Check the current status of any provider before you design around it.

## Worked example

A fictional retailer, Kaveri Mart, answers 30,000 staff questions a month from a handbook of 60,000 tokens. Suppose input costs 2 units per million tokens and output 8 units per million. Each answer is 300 output tokens. The question plus instructions is 500 tokens. RAG retrieves 2,500 tokens of passages.

```python runnable
PRICE_IN = 2.0 / 1_000_000    # made-up units per token
PRICE_OUT = 8.0 / 1_000_000
REQUESTS = 30_000

def monthly(context_tokens, base=500, out=300):
    per_request = (context_tokens + base) * PRICE_IN + out * PRICE_OUT
    return per_request, per_request * REQUESTS

for name, ctx in [("long context", 60_000), ("RAG", 2_500)]:
    per, total = monthly(ctx)
    print(f"{name:13s} per request {per:.4f}  per month {total:,.0f}")

# prompting only: no documents at all
per, total = monthly(0)
print(f"{'prompt only':13s} per request {per:.4f}  per month {total:,.0f}")

saving = monthly(60_000)[1] - monthly(2_500)[1]
print("RAG saves", f"{saving:,.0f}", "units a month before its own running costs")
```

Output:

```text
long context  per request 0.1234  per month 3,702
RAG           per request 0.0084  per month 252
prompt only   per request 0.0034  per month 102
RAG saves 3,450 units a month before its own running costs
```

Prompt only is cheapest but cannot answer handbook questions, so it is not a real option. Long context costs about 15 times as much as RAG here. If running the RAG index and its maintenance costs less than that difference, RAG is the sensible choice. With 300 requests a month instead of 30,000 the saving would be 100 times smaller (about 35 units), and long context would be the simpler design.

Now a second case. The same retailer wants every complaint reply in a fixed four-part structure with its own phrases. This is behaviour, not knowledge: try a prompt with three examples first. If a golden set still shows many replies breaking the structure, and traffic is high enough to repay the work, consider fine-tuning.

## Common mistakes

- Fine-tuning to "teach the company documents", then discovering wrong details and no way to cite or update them.
- Building RAG for a ten-page document that fits easily in the prompt.
- Comparing only per-request price and ignoring labelling, evaluation and retraining.
- Assuming a longer context window means the whole window is used equally well.
- Skipping the prompt baseline, so you cannot tell whether the complex solution helped.

## How this is done in industry

Teams usually start with a prompt and a small golden set, add retrieval when failures are missing facts, and consider fine-tuning only after failures are shown to be consistent behaviour problems with enough labelled examples. The decision is written down with the measured numbers: quality on the golden set, cost per request, latency and the effort to maintain.

A failure pattern seen in many projects is choosing the technique first ("we want to fine-tune") and looking for a problem afterwards. Another is never revisiting the choice: a newer model or a longer context window may make a custom pipeline unnecessary.

## Check yourself

1. A rule book changes every month and answers must cite the clause. Which approach?
2. Why is fine-tuning a poor way to add facts?
3. A request has 4,000 input and 500 output tokens at 2 and 8 units per million. What does it cost?
4. Name two costs of fine-tuning that are not per-request.

### Answers

1. Retrieval (RAG), since the knowledge changes and the answer must point to its source.
2. Facts stored in weights cannot be cited, updated cheaply or reliably recalled.
3. 4,000 x 0.000002 + 500 x 0.000008 = 0.008 + 0.004 = 0.012 units.
4. Any two of: preparing and reviewing data, training runs, evaluation, retraining when the base model changes.

## Do this now

Run the cost block with your own guess of requests per month and handbook size. It worked if you can state the traffic below which you would choose long context.

## Practise it

Write the approach-selection note for the LLM Practitioner assignment: one table with quality, cost, latency and maintenance for two options.

## Further study

- Liu and others, "Lost in the Middle: How Language Models Use Long Contexts", 2023.
- Your provider's current pages on prompt caching and fine-tuning availability.
