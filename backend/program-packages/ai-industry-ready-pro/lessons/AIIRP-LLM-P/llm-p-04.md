---

id: llm-p-04
title: "Fine-tuning: data, LoRA, QLoRA and evaluation"
minutes: 75
prerequisites:

- Pre-training, instruction tuning and preference tuning (Foundation level)
- Basic linear algebra

outcomes:

- Write supervised fine-tuning records and split them without leakage
- Calculate the number of trainable parameters added by LoRA
- Compare LoRA, QLoRA and full fine-tuning on memory and risk
- Design an evaluation that detects forgetting after fine-tuning

---

## Core explanation

### SFT data preparation

**Supervised fine-tuning (SFT)** trains a model on examples of input and the exact output you want. A common record is a conversation in a JSON Lines file, one per line:

```json
{
  "messages": [
    { "role": "system", "content": "You classify bank complaints." },
    { "role": "user", "content": "UPI debited twice for one payment." },
    {
      "role": "assistant",
      "content": "{\"category\": \"upi_duplicate_debit\", \"urgency\": \"high\"}"
    }
  ]
}
```

Libraries also accept prompt and completion pairs. What matters more than the format is the content:

- **Representative.** Include the messy inputs you will really see: spelling mistakes, mixed English and Hindi, missing details, requests that must be refused.
- **Consistent.** If two labellers give different answers to the same case, the model learns noise. Write labelling rules first.
- **Balanced.** A rare but important class needs enough examples.
- **Clean.** Remove duplicates, secrets and personal data you do not need.
- **Split before training.** Keep a validation set for choosing settings and a **test set** that you never use for choosing. If near-identical rows appear in both train and test (templated tickets that differ by an ID), scores are inflated. Split by source or template, not by row.

Quality beats quantity: a few hundred careful examples often teach a format better than many noisy ones. Do not assume a number; measure the curve of quality against training size.

### LoRA, QLoRA and PEFT

Full fine-tuning updates every weight, which needs a lot of GPU memory and produces a full copy of the model. **Parameter-efficient fine-tuning (PEFT)** trains a small number of new parameters instead.

**LoRA** (low-rank adaptation) freezes a weight matrix W of size m by n and learns two small matrices A (r by n) and B (m by r). The effective weight is `W + (alpha / r) * B A`. The rank `r` is usually small. Only A and B are trained, so the number of trainable values is `r * (m + n)` instead of `m * n`. The adapter can be merged into W afterwards, so inference is not slowed. The Hugging Face PEFT library implements this; `target_modules` chooses which layers get adapters.

**QLoRA** keeps the frozen base model quantised to 4 bits (using a data type called NF4, double quantisation and paged optimisers in the original paper) and trains LoRA adapters on top in higher precision. It sharply reduces memory, so larger models fit on a single GPU. It does not make the model better by itself; quantisation can cost some quality, so measure it.

| Method           | Trains                     | Memory  | Output            |
| ---------------- | -------------------------- | ------- | ----------------- |
| Full fine-tuning | All weights                | Highest | New full model    |
| LoRA             | Small matrices             | Lower   | Base plus adapter |
| QLoRA            | Small matrices, 4-bit base | Lowest  | Base plus adapter |

Several adapters can share one base model, for example one per department.

### When fine-tuning pays off

Fine-tuning is worth considering when the behaviour is stable, you have good examples, traffic is high, and a prompt cannot reach the target. Typical wins: a smaller cheaper model matching a larger one on a narrow task, shorter prompts, and consistent structure. It rarely pays for fast-changing facts or low volume.

Write a break-even estimate: one-off cost (data, training, evaluation) divided by the saving per request gives the number of requests needed to recover it. As of December 2026, some hosted self-serve fine-tuning options are being withdrawn (OpenAI is one), so open-weights models with your own training, or another provider's tuning service, may be the practical route.

### Catastrophic forgetting and evaluation after fine-tuning

**Catastrophic forgetting** means that training on a narrow task damages abilities the model had before: it may answer general questions worse, stop refusing unsafe requests, or reply in your complaint JSON format to everything. LoRA's frozen base reduces but does not remove the risk, because adapters can still change behaviour.

Evaluate three sets: the new task (test set), general abilities you rely on (a retention set), and safety and refusal cases. Compare the base and tuned model on each with identical settings. Overfitting shows as validation loss rising while training loss falls; stop early.

## Worked example

A layer has a 4,096 by 4,096 weight matrix. How many parameters does LoRA add at rank 8 and 16? Then a break-even estimate.

```python runnable
m = n = 4096
full = m * n
for r in (8, 16, 64):
    lora = r * (m + n)
    print(f"r={r:3d}: {lora:>9,} trainable vs {full:,} frozen ({100 * lora / full:.2f}%)")

one_off = 60_000          # made-up units: data, training, evaluation
saving_per_request = 0.004
print("break-even requests:", f"{one_off / saving_per_request:,.0f}")

# memory for 7 billion weights, ignoring everything else
weights = 7_000_000_000
for bits in (16, 4):
    print(f"{bits:2d}-bit weights: {weights * bits / 8 / 1e9:.1f} GB")
```

Output:

```text
r=  8:    65,536 trainable vs 16,777,216 frozen (0.39%)
r= 16:   131,072 trainable vs 16,777,216 frozen (0.78%)
r= 64:   524,288 trainable vs 16,777,216 frozen (3.12%)
break-even requests: 15,000,000
16-bit weights: 14.0 GB
 4-bit weights: 3.5 GB
```

At rank 8 the adapter for this layer has well under 1 percent of the parameters. Real memory use during training is higher than the weight figure, because activations, gradients and optimiser states need space too.

The break-even says 15 million requests are needed. At 100,000 requests a month that is 150 months: fine-tuning would not pay off through savings alone.

## Common mistakes

- Testing on rows that are near-copies of training rows.
- Comparing the tuned model with a weak prompt instead of the best prompt.
- Training on outputs that another model produced, without checking its terms or its errors.
- Judging by training loss only.
- Forgetting that a tuned model inherits the base model's licence and its limits.

## How this is done in industry

A typical flow is: baseline with prompting, build a versioned dataset with labelling rules and a second reviewer for a sample, train a small adapter, compare on the three sets, then release behind a flag with a rollback to the base model. Dataset, base model name, settings and results are recorded so a run can be repeated.

A failure pattern: the tuned model scores very well in testing and poorly in use, because the test set came from the same templates as the training data, or because live inputs drifted. Sampling real traffic into the next evaluation set, with personal data handled properly, catches this.

## Check yourself

1. A 1,000 by 2,000 matrix with LoRA rank 4: how many trainable values?
2. What does QLoRA quantise, and what does it train?
3. Why keep a retention set?
4. Why split by template rather than by row?

### Answers

1. 4 x (1,000 + 2,000) = 12,000, instead of 2,000,000.
2. It quantises the frozen base model to 4 bits and trains LoRA adapters on top.
3. To detect that training on the narrow task damaged general or safety behaviour.
4. Near-duplicate rows in train and test would make the test score reflect memorising.

## Do this now

Write five JSON Lines records for a task of your choice, including one messy input and one that should be refused. It worked if each line parses with `python -c "import json,sys; [json.loads(l) for l in open('data.jsonl')]"` without an error.

## Practise it

Do the data-preparation and evaluation-plan parts of the LLM Practitioner assignment: dataset rules, split method and the three evaluation sets.

## Further study

- Hu and others, "LoRA: Low-Rank Adaptation of Large Language Models", 2021.
- Dettmers and others, "QLoRA: Efficient Finetuning of Quantized LLMs", 2023.
- [Hugging Face PEFT conceptual guide on LoRA](https://huggingface.co/docs/peft/main/en/conceptual_guides/lora).
