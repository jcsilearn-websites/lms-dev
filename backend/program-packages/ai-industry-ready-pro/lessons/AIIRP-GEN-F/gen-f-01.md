---

id: gen-f-01
title: What generative AI is and how it produces content
minutes: 60
prerequisites:

- Basic Python
- School-level probability

outcomes:

- Compare generative and discriminative models using what each one learns and returns
- Explain how a text generator builds its output one token at a time
- Explain how an image generator turns random noise into a picture
- Calculate the probability of a short sequence from a table of next-word probabilities

---

## Core explanation

### Generative versus discriminative models

A **model** is a function with adjustable numbers (**parameters**) that are set from data. Two broad families differ in the question they answer.

A **discriminative model** learns to separate or label inputs. Given an input _x_, it estimates which label _y_ fits: written as P(y | x), "the probability of y given x". A spam filter that returns "spam, 0.94" is discriminative. It needs only enough knowledge to draw a boundary between the classes.

A **generative model** learns what the data itself looks like, either the distribution P(x) or the distribution of one part given another. Because it has learned a distribution, you can **sample** from it, which means draw a new example that was not copied from a single training item. A model that writes a new email, draws a new face or produces a Python function is generative.

| Aspect         | Discriminative            | Generative                           |
| -------------- | ------------------------- | ------------------------------------ |
| Question       | Which label fits x?       | What x is plausible?                 |
| Typical output | A class or a score        | New text, image or audio             |
| Example        | Fraud or not fraud        | Draft a reply to a customer          |
| Typical check  | Accuracy on labelled data | Quality, truth and safety of content |

The line is not absolute. A large language model can be asked to classify ("answer spam or ham"), so a generative model can do a discriminative job. The reverse is not true: a plain classifier cannot write you an email. Choose by the job. If a bank only needs a yes or no on each UPI transaction, a small classifier is usually cheaper, faster and easier to test than a large generator.

> **Key idea:** A discriminative model picks among answers you already defined. A generative model produces the answer itself.

### How text and image generators produce output

**Text.** Text generators are usually **large language models** (LLMs). The text is split into **tokens**, which are words or pieces of words. The model reads the tokens so far and returns a probability for every possible next token. The program picks one token, appends it, and runs the model again. This repeats until the model produces a stop token or a length limit is reached. This is called **autoregressive** generation.

Two consequences follow. First, the model does not look up a stored answer; it computes a likely continuation. A fluent sentence can therefore be false. Second, the picking step can involve chance. A setting called **temperature** controls how adventurous the choice is: low values favour the most probable token, higher values spread the choice. So the same prompt can give different answers on different runs.

**Images.** Many image generators use **diffusion**. Training takes real images, adds random noise in many small steps, and teaches a neural network to estimate the noise that was added. To generate, the process starts from pure noise and removes a little estimated noise at each step until a picture appears. A text prompt is turned into numbers that guide every step, so the result matches the description. Several well-known systems run this process on a compressed representation of the image and not on raw pixels, which saves computation. The lesson on generative AI beyond text covers the intuition in more detail.

**What both share.** Both learned statistical patterns from large datasets. Neither stores a database of facts with guaranteed correct answers, and neither knows when it is wrong unless something outside it checks. Both are shaped by their training data, including its gaps and biases.

## Worked example

Here is a tiny "language model" that you can calculate by hand. It uses only the previous word, which real LLMs do not, but the mechanics of generation are the same.

Suppose the model learned these next-word probabilities.

| Previous word | Next word and probability |
| ------------- | ------------------------- |
| the           | train 0.6, bus 0.4        |
| train         | is 0.7, was 0.3           |
| is            | late 0.8, full 0.2        |

The probability of generating "train is late" after "the" is the product of the three steps: 0.6 × 0.7 × 0.8 = 0.336. The sequence "bus" has no continuation in the table, so we leave it out. The program below samples many sentences and compares the observed share with 0.336.

```python runnable
import random

model = {
    "the": [("train", 0.6), ("bus", 0.4)],
    "train": [("is", 0.7), ("was", 0.3)],
    "is": [("late", 0.8), ("full", 0.2)],
}

def generate(rng):
    word, out = "the", []
    while word in model:
        words, probs = zip(*model[word])
        word = rng.choices(words, weights=probs)[0]
        out.append(word)
    return " ".join(out)

rng = random.Random(7)
runs = 100_000
hits = sum(generate(rng) == "train is late" for _ in range(runs))
print("calculated:", round(0.6 * 0.7 * 0.8, 3))
print("observed:  ", round(hits / runs, 3))
```

Output:

```text
calculated: 0.336
observed:   0.337
```

Notice what this model can never say: any sentence using a word it did not see. It can also produce "train is late" when the train is on time, because nothing in the table connects the words to the real timetable.

Now contrast a discriminative function for the same domain. It receives a delay in minutes and returns a label, for example `"late" if delay > 5 else "on time"`. It never writes a sentence, but it can be tested exactly against records.

## Common mistakes

- Saying a generator "searches the internet for the answer". A model on its own generates from learned patterns. Some products add search, but that is an extra component.
- Believing fluent text is correct text. Fluency comes from the training objective; truth is not guaranteed by it.
- Assuming one prompt always gives one answer. Sampling settings and service behaviour can change the output.
- Using a generator for a task a rule or a small classifier does well, such as checking whether a PIN code has six digits.
- Thinking an image generator "pastes together" parts of stored photos. It synthesises pixels from a learned process, although it can sometimes reproduce things close to its training data, which matters for copyright and privacy.

## How this is done in industry

Teams first decide whether the task needs generation at all. A support team at a fictional retailer, Kaveri Mart, might use a classifier to route each ticket to billing or delivery, and an LLM only to draft the reply, which a person approves before sending. The classifier is measured on accuracy; the drafts are measured by review: is it correct, polite and based on the right order record.

Roles involved usually include an application developer who calls a model through an API, a data or ML engineer who prepares test examples, a domain owner who decides what a good answer is, and someone responsible for privacy and security. The trade-offs are cost per request, response time, quality, and where the data goes.

A common failure pattern is launching a generator because a demonstration looked impressive, without a test set. The demonstration used five friendly inputs. Real inputs include misspellings, mixed Hindi and English, missing order numbers and angry messages, and the system fails quietly by writing a confident but wrong reply.

## Check yourself

1. A model predicts whether a loan application will default. Is it generative or discriminative, and why?
2. Why can an LLM write a well-formed sentence about a book that does not exist?
3. In the toy table above, what is the probability of "train was" after "the"?
4. What does a diffusion image generator start from when it creates a picture?

### Answers

1. Discriminative: it estimates a label from the input and does not produce new applications.
2. It generates probable tokens from patterns of how titles and descriptions look; nothing in that step verifies the book exists.
3. 0.6 × 0.3 = 0.18, the product of the two step probabilities.
4. From random noise, which it denoises step by step under the guidance of the prompt.

## Do this now

Edit the toy program: add `"late": [("again", 0.5), ("today", 0.5)]` to the model. Before running, calculate by hand the probability of "train is late again". It worked if the observed share for that exact sentence, after you change the comparison string, is close to your figure (0.6 × 0.7 × 0.8 × 0.5 = 0.168).

## Practise it

Open the AI Skills Lab, choose "LLM Lab" and use the Sampling Lab. Run one short prompt with a low temperature and then a higher one, and write down how the answers differ. Each run uses part of your budget, so plan your two runs first.

## Further study

- Denoising Diffusion Probabilistic Models, Ho, Jain and Abbeel: [arXiv 2006.11239](https://arxiv.org/abs/2006.11239).
- High-Resolution Image Synthesis with Latent Diffusion Models, Rombach and others: [arXiv 2112.10752](https://arxiv.org/abs/2112.10752).
