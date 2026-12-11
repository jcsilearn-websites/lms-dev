---

id: llm-a-03
title: Distillation, quantisation, pruning and small models
minutes: 90
prerequisites:

- Softmax and cross-entropy
- How neural network weights are stored

outcomes:

- Explain knowledge distillation and the role of temperature
- Calculate model size and rounding error under quantisation
- Compare quantisation, pruning and distillation as ways to shrink a model
- Evaluate whether an on-device small model fits a given constraint

---

## Core explanation

### Knowledge distillation

**Distillation** trains a small **student** to imitate a large **teacher**. A normal training label says only that the right class is "cat". The teacher's probabilities say more: cat 0.9, lynx 0.08, truck almost zero. Those relative values, often called **soft targets**, carry how the teacher generalises.

To expose them, both sets of logits are divided by a **temperature** T before the softmax. T above 1 flattens the distribution, so small probabilities become visible to the loss. A common loss, following Hinton, Vinyals and Dean, is

`loss = a * T^2 * KL(teacher_T || student_T) + (1 - a) * CE(label, student)`

Here KL measures how far the student's distribution is from the teacher's, and CE is the ordinary cross-entropy with the true label. The factor `T^2` keeps the size of the soft-target gradient comparable as T changes. At inference the student runs with T = 1.

For language models distillation often means training the student on text the teacher generated, including reasoning traces, when only the teacher's text is available through an API. Check the provider's terms first, because some forbid using outputs to train competing models. A student also inherits the teacher's mistakes and biases, and tends to do worst on inputs unlike the distillation data.

### Quantisation and pruning

**Quantisation** stores numbers with fewer bits. In the common affine scheme a real value _x_ becomes an integer `q = round(x / s) + z`, where _s_ is the **scale** and _z_ the **zero point**, and is read back as `x' = s * (q - z)`. The rounding error is at most s/2 for values inside the range. Values outside the range are clipped, so a single **outlier** weight forces a large scale and hurts all the others. This is why scales are computed per channel or per small block of weights.

| Choice                      | Meaning                                               |
| --------------------------- | ----------------------------------------------------- |
| Weights only                | Smaller, less memory traffic; activations stay 16-bit |
| Weights and activations     | Integer arithmetic; needs calibration data            |
| Post-training               | Convert a finished model (GPTQ, AWQ are such methods) |
| Quantisation-aware training | Train while simulating rounding; better, costlier     |

Weight memory is parameters times bits divided by 8. A 7 billion parameter model takes 14 GB at 16 bits, 7 GB at 8 bits and 3.5 GB at 4 bits, plus a little for scales. Accuracy loss at 8 bits is usually small; at 4 bits it depends on the model and task, and below that it rises quickly. Measure on your task, not only on a general benchmark.

**Pruning** removes weights or structures. **Unstructured** pruning sets individual weights to zero. It shrinks a compressed file but dense hardware still multiplies the zeros, so speed does not improve without sparse kernels or hardware support. **Structured** pruning removes whole attention heads, neurons or layers. The tensors become smaller and run faster everywhere, but each removal costs more accuracy, so some fine-tuning usually follows.

Compared simply: quantisation keeps the architecture and changes precision; pruning removes parts of it; distillation trains a new, smaller one. They combine, for example distil, then quantise.

### Small and on-device models

Small models, from under a billion to roughly ten billion parameters, can run on a laptop or phone. Reasons to do so: data stays on the device, it works offline, there is no per-request fee, and latency does not depend on the network. Costs: weaker knowledge and reasoning, battery and heat, a download of gigabytes, and updates that you must ship to devices you do not control.

For generating text one token at a time, the processor reads nearly all weights from memory for every token. So a useful upper bound is

`tokens per second <= memory bandwidth / bytes of weights`

With 50 GB/s of bandwidth and a 2 GB model, the ceiling is 25 tokens per second. Real speed is lower. This also explains why quantisation speeds up on-device generation: fewer bytes to move.

A common hybrid design keeps simple tasks local and sends hard ones to a server, with the user told when data leaves the device. A model file on a device can be copied, so never embed secrets in it or in its prompt.

## Worked example

The program computes soft targets, quantises a small weight list to 8 bits and 4 bits, and estimates size and speed.

```python runnable
from math import exp

def softmax(z, T=1.0):
    e = [exp(v / T) for v in z]
    return [round(v / sum(e), 3) for v in e]

logits = [6.0, 3.0, 0.0]
print("T=1", softmax(logits))
print("T=4", softmax(logits, 4))

def quantise(w, bits):
    levels = 2 ** (bits - 1) - 1          # symmetric: z = 0
    s = max(abs(v) for v in w) / levels
    back = [round(v / s) * s for v in w]
    return s, max(abs(a - b) for a, b in zip(w, back))

weights = [0.42, -0.37, 0.05, -0.02, 0.11]
for name, w in (("normal", weights), ("with outlier", weights + [4.0])):
    for bits in (8, 4):
        s, err = quantise(w, bits)
        print(f"{name:12s} {bits}-bit scale={s:.4f} max_error={err:.4f}")

params = 3e9
for bits in (16, 8, 4):
    gb = params * bits / 8 / 1e9
    print(f"{bits:2d}-bit {gb:.1f} GB, at most {50 / gb:.1f} tokens/s at 50 GB/s")
```

Output:

```text
T=1 [0.95, 0.047, 0.002]
T=4 [0.59, 0.279, 0.132]
normal       8-bit scale=0.0033 max_error=0.0009
normal       4-bit scale=0.0600 max_error=0.0200
with outlier 8-bit scale=0.0315 max_error=0.0155
with outlier 4-bit scale=0.5714 max_error=0.2014
16-bit 6.0 GB, at most 8.3 tokens/s at 50 GB/s
 8-bit 3.0 GB, at most 16.7 tokens/s at 50 GB/s
 4-bit 1.5 GB, at most 33.3 tokens/s at 50 GB/s
```

Three things to read from this. At T = 4 the third class rises from 0.002 to 0.132, so the student can learn from it. One outlier of 4.0 makes the 4-bit scale about ten times coarser, and the small weights are destroyed. And a 3 billion parameter model at 4 bits needs 1.5 GB, which fits a phone with spare memory, while the 16-bit version at 6 GB may not.

## Common mistakes

- Quoting file size as memory need. The KV cache, activations and runtime come on top.
- Expecting unstructured pruning to speed up a dense GPU.
- Distilling without a held-out set from real traffic, then finding gaps in production.
- Judging a quantised model only on average accuracy. Rare cases, numbers, code and non-English text can degrade more than the average. Test Tamil or Hindi inputs separately if your users write them.
- Choosing a small model before knowing whether the task needs knowledge it does not have. Retrieval may be required.

## How this is done in industry

The usual order is: build an evaluation set, prove the task works with a strong model, then shrink while watching the metric. A team may try an existing small model with a good prompt, then fine-tune it, then distil, then quantise, stopping when the target is met. Each artefact is stored with its base model, data version, quantisation method and scores, so that a regression can be traced.

On devices, engineers measure on the cheapest supported phone, not the developer's flagship, and record peak memory, time to first token, tokens per second over a long session (thermal throttling lowers it) and battery use. A typical failure pattern is a **calibration mismatch**: scales are chosen using English prose and the deployed inputs are code-mixed chat, so activations clip. Calibration data must look like real input.

## Check yourself

1. Why multiply the distillation loss by T^2?
2. A 13 billion parameter model is quantised to 4 bits. Roughly how large are the weights?
3. Why does one outlier damage quantisation of a whole group?

### Answers

1. Dividing logits by T shrinks the soft-target gradients by about 1/T^2, so the factor keeps their weight against the hard-label term stable when T changes.
2. 13e9 * 4 / 8 = 6.5 GB, plus scales and metadata.
3. The scale is set by the largest absolute value, so every other weight is rounded to a coarse grid. Smaller groups or per-channel scales limit the damage.

## Do this now

In the program, quantise the outlier as its own group with its own scale and the five small weights as another. Compare the maximum error of the small weights at 4 bits with the "with outlier" line. You succeed if it returns to the "normal" value.

## Practise it

In the LLM Advanced assignment, state which model size and precision you would deploy and show the memory arithmetic. The "LLM Lab" Sampling Lab shows the same temperature effect on a distribution.

## Further study

- [Distilling the Knowledge in a Neural Network (Hinton, Vinyals, Dean)](https://arxiv.org/abs/1503.02531)
- GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers (Frantar and others).
- AWQ: Activation-aware Weight Quantization (Lin and others).
