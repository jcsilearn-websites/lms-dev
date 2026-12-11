---

id: llm-f-06
title: Sampling and determinism
minutes: 60
prerequisites:

- How an LLM generates text
- Probabilities and basic Python

outcomes:

- Calculate the effect of temperature on next-token probabilities
- Apply top-k and top-p filtering to a distribution
- Explain why identical requests can give different outputs
- Choose decoding settings that suit a given task

---

## Core explanation

### Temperature, top-p and top-k

At each step the model produces **logits**, one score per token. **Softmax** converts them into probabilities. **Temperature** T divides the logits before softmax: p_i = exp(z_i / T) / sum of exp(z_j / T).

- T below 1 sharpens the distribution: likely tokens become even more likely.
- T equal to 1 leaves it as the model produced it.
- T above 1 flattens it: unlikely tokens get more chance.
- As T approaches 0 the method behaves like always taking the top token.

Temperature changes only how the same knowledge is sampled. A low temperature does not make wrong facts right; if the most likely continuation is wrong, you get it reliably.

**Top-k** keeps only the k most probable tokens and renormalises their probabilities. **Top-p**, or **nucleus sampling** (Holtzman and others, 2019), keeps the smallest set of most probable tokens whose total probability reaches p, then renormalises. Top-p adapts: when the model is sure, the nucleus is tiny; when it is unsure, the nucleus is larger. A common order is temperature first, then filtering, then a random draw, although implementations differ.

> **Note:** Not every hosted model lets you set these. As of December 2026, Google Cloud's reference says custom temperature, top-p and top-k are ignored by Gemini 3.6 Flash and later, and Anthropic's documentation says newer Claude models reject non-default values with an error. Open-weight serving tools and some APIs still support them. Read the documentation for your exact model.

### Greedy decoding, seeds and why output is not perfectly deterministic

**Greedy decoding** always takes the highest probability token. It is repeatable in theory and suits short factual extraction, but it can loop or produce dull text, and the locally best token need not give the best whole sentence.

When sampling, a **seed** initialises the pseudo-random generator so the same random choices happen again. Some APIs accept a seed and describe it as best effort, not a guarantee.

Even at temperature 0, hosted services can give different outputs for the same prompt. Reasons include:

- Floating-point addition is not associative: (a + b) + c can differ slightly from a + (b + c), so a different order of operations can flip a near-tie.
- The server groups requests into **batches** and, on some implementations, the batch size changes the order of operations inside a request. A 2025 study by Thinking Machines Lab identified this as the main cause in the setups it examined.
- Providers update models, hardware or software behind the same name.
- Tools, retrieval results or the current date may change what the model receives.

Once one token differs, every later token is conditioned on it, so the outputs can drift far apart. Design your system so it does not rely on identical text: validate the structure, compare the meaning, or use plain code for steps that must be exact.

## Worked example

The next word after "The sky is" has four candidates with logits 2.0, 1.0, 0.5 and -1.0.

```python runnable
import math, random

logits = {"blue": 2.0, "grey": 1.0, "clear": 0.5, "green": -1.0}

def softmax(logits, temperature):
    scaled = {k: v / temperature for k, v in logits.items()}
    top = max(scaled.values())
    exp = {k: math.exp(v - top) for k, v in scaled.items()}
    total = sum(exp.values())
    return {k: v / total for k, v in exp.items()}

def top_k(probs, k):
    keep = sorted(probs, key=probs.get, reverse=True)[:k]
    total = sum(probs[t] for t in keep)
    return {t: probs[t] / total for t in keep}

def top_p(probs, p):
    keep, mass = [], 0.0
    for t in sorted(probs, key=probs.get, reverse=True):
        keep.append(t)
        mass += probs[t]
        if mass >= p:
            break
    return {t: probs[t] / mass for t in keep}

def show(name, probs):
    print(name.ljust(10), {t: round(v, 3) for t, v in probs.items()})

for t in (0.5, 1.0, 2.0):
    show(f"T={t}", softmax(logits, t))
base = softmax(logits, 1.0)
show("top-k 2", top_k(base, 2))
show("top-p 0.8", top_p(base, 0.8))

rng = random.Random(7)
picks = rng.choices(list(base), weights=list(base.values()), k=8)
print("seed 7:", picks)
```

Output:

```text
T=0.5      {'blue': 0.842, 'grey': 0.114, 'clear': 0.042, 'green': 0.002}
T=1.0      {'blue': 0.609, 'grey': 0.224, 'clear': 0.136, 'green': 0.03}
T=2.0      {'blue': 0.434, 'grey': 0.263, 'clear': 0.205, 'green': 0.097}
top-k 2    {'blue': 0.731, 'grey': 0.269}
top-p 0.8  {'blue': 0.731, 'grey': 0.269}
seed 7: ['blue', 'blue', 'grey', 'blue', 'blue', 'blue', 'blue', 'blue']
```

At T = 1, top-p 0.8 keeps "blue" (0.609) and "grey" (running total 0.833, at least 0.8) and drops the rest. Run the program twice: the seeded draws are identical, because this is local code with a fixed order of arithmetic. A hosted model gives no such promise.

## Common mistakes

- Believing temperature 0 guarantees identical answers.
- Raising temperature to make an answer "smarter". It only adds variety.
- Changing temperature, top-p and top-k all at once, so you cannot tell which mattered.
- Writing tests that compare model output as an exact string.
- Assuming a setting was applied without checking that the model supports it.

## How this is done in industry

Extraction, classification and code generation usually run with little randomness where the model allows it; brainstorming uses more. Teams record the model id and all settings with every response, and test behaviour over repeated runs rather than one. A typical failure pattern is a "flaky" feature: a parser expects exactly `Yes`, the model sometimes answers `Yes.` or adds a sentence, and the error appears only now and then. The fix is a structured output format, validation, and a retry or fallback, not a lower temperature alone.

## Check yourself

1. What happens to the probabilities as temperature rises from 1 to 2?
2. How is top-p different from top-k?
3. Why can two identical temperature 0 requests differ?
4. Which settings would you pick for extracting a date from a form?

### Answers

1. They move closer together, so less likely tokens are chosen more often.
2. Top-k keeps a fixed number of tokens; top-p keeps as many as needed to reach a probability mass.
3. Batch effects and floating-point ordering can change near-ties, and providers can change what runs behind a model name.
4. Low or zero temperature where supported, with the output validated in code, since the task has one right answer.

## Do this now

Change the logit of "blue" to 4.0 and run the code. Predict first which tokens the top-p 0.8 line keeps. You know it worked when your prediction matches the output and you can explain it from the T = 1.0 probabilities.

## Practise it

In the "LLM Lab", use the Sampling Lab: run one prompt at two temperatures with several runs each and compare variety and token counts. Each run uses part of your daily budget. If your college's model ignores the setting, record that finding. This evidence belongs in the LLM and PaLM Foundation assignment.

## Further study

- Holtzman and others, [The Curious Case of Neural Text Degeneration](https://arxiv.org/abs/1904.09751)
- Thinking Machines Lab, [Defeating Nondeterminism in LLM Inference](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/)
