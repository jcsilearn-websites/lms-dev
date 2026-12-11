---

id: gen-f-04
title: Generative AI beyond text
minutes: 60
prerequisites:

- What generative AI is and how it produces content
- Basic Python

outcomes:

- Compare image, audio, video and code generation by input, output and typical failure
- Explain the forward noising and reverse denoising steps of a diffusion model
- Calculate a noisy value from a clean value, a noise value and a signal fraction
- Evaluate generated code or media with checks suited to its type

---

## Core explanation

### Image, audio, video and code generation

Generative methods now work on many kinds of data. The idea is the same (learn patterns, then sample), but inputs, outputs and failures differ.

| Type  | Typical input               | Output          | Typical failure                   |
| ----- | --------------------------- | --------------- | --------------------------------- |
| Image | Text, sometimes a picture   | Picture         | Wrong counts, hands, garbled text |
| Audio | Text or a voice sample      | Speech or music | Odd stress, cloned voices misused |
| Video | Text or image               | Short clip      | Objects change between frames     |
| Code  | Description or partial code | Source code     | Wrong logic, invented packages    |

**Image** generators turn a description into pixels. Use them for mock-ups and illustrations; check small details, text inside the picture and anything that claims to show a real event.

**Audio** includes text-to-speech, speech recognition (which is more discriminative, converting sound to text) and music generation. Voice cloning needs only a short sample in some tools, so it is a fraud risk: a call that sounds like a relative asking for a UPI transfer should be checked through a number you already know.

**Video** is hardest because frames must stay consistent over time. A person's shirt may change colour or a hand may merge with a cup.

**Code** generators are LLMs trained on large code collections. Output often looks correct and compiles, which is exactly why it must be read and tested. Research on code-writing models has found that they sometimes recommend **packages that do not exist**, a problem called package hallucination. Someone could register such a name with harmful content, so check that a dependency is real and trusted before installing it.

### Diffusion model intuition

A **diffusion model** has two processes.

The **forward process** takes a clean image and adds a little Gaussian noise at each of many steps until it looks like pure static. Nothing is learned here; it is a fixed recipe. A convenient formula jumps straight to step _t_: x_t = sqrt(a) × x0 + sqrt(1 − a) × noise, where x0 is the clean value, a is the fraction of signal remaining (between 0 and 1) and noise is a random number with mean 0 and variance 1. When a is near 1 the picture is almost clean; when a is near 0 it is almost all noise.

The **reverse process** is what the network learns. It receives a noisy image and the step number and predicts the noise inside it. Subtracting a suitable share of that noise gives a slightly cleaner image. Starting from static and repeating this produces a new picture. In a text-to-image system the prompt is encoded as numbers that guide each prediction. **Latent diffusion** performs these steps on a smaller compressed version made by an autoencoder and decodes the result into pixels at the end, which saves a great deal of computation.

Why many small steps? Guessing a whole picture from static in one jump is very hard. Estimating a small amount of noise is a much easier problem, and mistakes can be corrected in later steps.

## Worked example

Take one pixel with clean value x0 = 2.0 and a random noise value of −1.0. With a = 0.64, sqrt(a) = 0.8 and sqrt(1 − a) = 0.6, so x = 0.8 × 2.0 + 0.6 × (−1.0) = 1.0. If the network predicts the noise exactly, we recover x0 = (x − 0.6 × noise) / 0.8 = (1.0 + 0.6) / 0.8 = 2.0. The program shows what happens as a falls and when the prediction is slightly wrong.

```python runnable
from math import sqrt

x0, noise = 2.0, -1.0
for a in (0.99, 0.64, 0.10):
    x = sqrt(a) * x0 + sqrt(1 - a) * noise
    exact = (x - sqrt(1 - a) * noise) / sqrt(a)
    guess = noise + 0.1
    off = (x - sqrt(1 - a) * guess) / sqrt(a)
    print(f"a={a:.2f} noisy={x:.3f} exact={exact:.3f} guess_error={off - x0:.3f}")
```

Output:

```text
a=0.99 noisy=1.890 exact=2.000 guess_error=-0.010
a=0.64 noisy=1.000 exact=2.000 guess_error=-0.075
a=0.10 noisy=-0.316 exact=2.000 guess_error=-0.300
```

The same error of 0.1 in the noise estimate barely matters when the image is nearly clean (a = 0.99) and matters a lot when it is mostly noise (a = 0.10). That is one reason generation works in many steps and does not jump from static to the answer.

Now check generated code. Suppose a model returns this for "average of a list of marks" (illustrative output):

```python runnable
def average(marks):
    return sum(marks) / len(marks)

for case in ([40, 60], [100], []):
    try:
        print(case, average(case))
    except ZeroDivisionError:
        print(case, "fails: empty list")
```

Output:

```text
[40, 60] 50.0
[100] 100.0
[] fails: empty list
```

The code handles normal input and crashes on an empty list. A test of edge cases found this in seconds; reading the happy path would not.

## Common mistakes

- Thinking diffusion "cuts out" a stored photo and cleans it. It starts from random noise.
- Mixing up the two processes: the forward process adds noise and is fixed; the reverse process removes noise and is learned.
- Trusting text drawn inside a generated image, such as a certificate or a signboard.
- Running generated code, or installing suggested packages, without reading and testing.
- Using a real person's face or voice without permission.

## How this is done in industry

Product teams use image generation for drafts and variants that a designer then edits; audio generation for narration and accessibility; code assistants inside editors with the same code review and automated tests as human code. Roles include designers, developers, reviewers and a legal or policy person who decides what may be published.

Trade-offs include cost per image or second of audio, waiting time, control (can you get the same character twice?) and rights to the output. Platforms and laws increasingly expect synthetic media to be identified; for example, India amended its intermediary rules in 2026 to require labelling of certain synthetically generated audio and visual content on platforms (as of December 2026, see the next lesson).

A common failure pattern: a team publishes a generated banner without zooming in and later finds misspelled words or an impossible hand. Another is code pasted into production because it passed one manual run.

## Check yourself

1. Which diffusion process is learned from data?
2. A pixel is 1.0, noise is 0.5 and a = 0.36. What is the noisy value?
3. Why test generated code with an empty or very large input?

### Answers

1. The reverse (denoising) process: the network learns to predict the noise; the forward process is a fixed recipe.
2. sqrt(0.36) = 0.6 and sqrt(0.64) = 0.8, so 0.6 × 1.0 + 0.8 × 0.5 = 1.0.
3. Generated code often handles only the typical case; edge inputs show crashes or wrong results that normal runs hide.

## Do this now

Run the diffusion program with a = 0.25 added to the list. First calculate the noisy value by hand: 0.5 × 2.0 + sqrt(0.75) × (−1.0). It worked if your figure matches the program's to two decimal places (about 0.13).

## Practise it

In the AI Skills Lab, open "Prompt Arena" and look at a transform challenge. Think about how you would test its output automatically: which parts could a program check, and which need a human? Then complete one run and compare with your guess.

## Further study

- Denoising Diffusion Probabilistic Models, Ho, Jain and Abbeel: [arXiv 2006.11239](https://arxiv.org/abs/2006.11239).
- High-Resolution Image Synthesis with Latent Diffusion Models, Rombach and others: [arXiv 2112.10752](https://arxiv.org/abs/2112.10752).
- We Have a Package for You (package hallucinations), Spracklen and others: [arXiv 2406.10279](https://arxiv.org/abs/2406.10279).
