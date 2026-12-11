---

id: llm-f-04
title: "How models are trained: pre-training to alignment"
minutes: 60
prerequisites:

- Tokens and tokenisation
- Basic idea of gradient descent

outcomes:

- Explain what pre-training teaches a model and how the loss is computed
- Compare base, instruction-tuned and preference-tuned models
- Describe the RLHF and DPO procedures and their trade-offs
- Evaluate which training stage or technique fits a given problem

---

## Core explanation

### Pre-training

**Pre-training** is the first and most expensive stage. The model reads a very large collection of text and code and learns to predict the next token. This is **self-supervised** learning: the correct answer is simply the next token in the data, so no human labels are needed.

For each position the model outputs a probability for every token. The **cross-entropy loss** is minus the natural logarithm of the probability given to the token that actually came next. A confident correct prediction gives a small loss; a low probability gives a large one. **Gradient descent** adjusts the parameters to lower the average loss. A related measure, **perplexity**, is e raised to the average loss.

To predict text well, a model has to pick up grammar, facts that appear often, styles, and patterns of reasoning. The result is a **base model**. A base model continues text; it does not reliably follow requests. Given "What is the capital of India?", it might continue with more quiz questions, because that is a plausible continuation of such a document.

Pre-training data shapes the model. It has a **knowledge cutoff** (it knows little about events after its data was gathered), it can repeat biases and errors in the data, and it may memorise some text verbatim, which raises privacy and copyright concerns.

### Instruction tuning (SFT)

**Supervised fine-tuning (SFT)**, often called **instruction tuning**, continues training on a much smaller set of examples that pair a request with a good response. The loss is the same next-token loss, usually counted only on the response part. After SFT the model treats "Summarise this notice" as a task to do rather than text to continue.

The quality and variety of the examples matter more than sheer volume. Data written by people is expensive; teams also use model-generated data that humans check. SFT teaches the format and style that the examples show, including their mistakes. It does not guarantee that the model knows a fact it never learned, and training on answers that contain facts the base model does not know can encourage confident invention.

### Preference tuning: RLHF and DPO

SFT shows the model one good answer per prompt. **Preference tuning** instead uses comparisons: "for this prompt, answer A is better than answer B". Humans (or a model guided by written principles) produce these comparisons.

**Reinforcement learning from human feedback (RLHF)**, as described for InstructGPT in 2022, has three steps:

1. supervised fine-tuning on demonstrations;
2. training a **reward model** on human rankings of outputs, so it can score any answer;
3. using reinforcement learning (often the PPO algorithm) to make the model produce higher-scoring answers, with a penalty for drifting too far from the SFT model.

**Direct preference optimisation (DPO)** skips the separate reward model and the reinforcement learning loop. It trains the model directly on the preference pairs with a classification-style loss that raises the probability of the chosen answer relative to the rejected one, compared with a frozen reference model. It is simpler and needs less machinery. Both depend on the quality of the preferences.

Preference tuning is a main tool for **alignment**: making behaviour more helpful, honest and safe. It has known risks. A model can learn to please raters by being long, agreeable or confident (**sycophancy**), or exploit weaknesses of the reward model (**reward hacking**).

## Worked example

Suppose the true next token is "Delhi". Compare the loss in three situations using the natural logarithm.

| Probability given to "Delhi" | Loss = -ln p |
| ---------------------------- | ------------ |
| 0.70                         | 0.357        |
| 0.20                         | 1.609        |
| 0.10                         | 2.303        |

A model that moves from 0.10 to 0.70 has reduced the loss at this position by about 1.95. Training lowers the average over a huge number of such positions. If the average loss on a test set were 1.609, perplexity would be e^1.609 = 5, roughly "as uncertain as choosing among 5 equally likely tokens".

Now the same question at three stages, as illustrative output:

```text
Prompt: How do I apply for a duplicate ID card?

Base model (illustrative output):
How do I apply for a duplicate fee receipt? How do I apply for ...

After SFT (illustrative output):
Submit a written application to the college office with a copy of
your admission letter. The new card is issued in three days.

After preference tuning (illustrative output):
The steps depend on your college. Usually you file an application,
attach proof of identity and pay a fee. Please confirm the exact
forms and time with your college office.
```

The second answer follows the request but states details nobody gave it. The third is more useful because it says what it does not know. Such behaviour has to be taught; it is not automatic.

## Common mistakes

- Saying a model "learns from my chat" in the moment. Its weights do not change while you use it; changing them requires a training run.
- Fine-tuning to add fast-changing facts. Retrieval (putting current documents in the prompt) is usually the better tool for that.
- Assuming RLHF makes answers true. It optimises what raters prefer.
- Confusing a reward model with the language model: the reward model only scores answers.

## How this is done in industry

Pre-training from scratch is done by organisations with large compute budgets. Most teams start from an existing model and, in increasing order of effort, try better prompts, retrieval, then fine-tuning. Fine-tuning is chosen for stable behaviour such as a house style, a fixed output format or a narrow classification task, and needs a held-out evaluation set to show that it helped. A typical failure pattern is tuning on a few hundred near-identical examples: the model imitates their phrasing everywhere and gets worse on unfamiliar requests. Teams therefore compare the tuned and original model on the same test set, including safety prompts, before release.

## Check yourself

1. Why does pre-training not need human labels?
2. Give one behaviour that separates a base model from an instruction-tuned one.
3. What does the reward model do in RLHF, and what does DPO do instead?
4. A college wants answers about this week's timetable. Is fine-tuning the first choice?

### Answers

1. The next token in the data is itself the label.
2. A base model continues the text; an instruction-tuned model carries out the request.
3. It scores answers so reinforcement learning can improve the model; DPO trains directly on preference pairs without that model or loop.
4. No. The timetable changes often, so put the current document in the prompt (retrieval) and update the document, not the model.

## Do this now

Write one prompt and two candidate answers: one accurate and modest, one confident but unverifiable. Write down which a rater should prefer and the written rule you would give raters. You know it worked if another student, using only your rule, picks the same answer.

## Practise it

Use the module quiz. In the LLM and PaLM Foundation assignment, note which stage you would change to fix a named weakness in a model, and justify it in three sentences.

## Further study

- Ouyang and others, [Training language models to follow instructions with human feedback](https://arxiv.org/abs/2203.02155)
- Rafailov and others, [Direct Preference Optimization](https://arxiv.org/abs/2305.18290)
