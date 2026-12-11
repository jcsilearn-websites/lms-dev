---

id: llm-f-01
title: Tokens, tokenisation and cost
minutes: 60
prerequisites:

- Basic Python

outcomes:

- Explain how an LLM generates text one token at a time
- Apply the BPE merge procedure to a small word list
- Calculate the cost of an API request from its token counts
- Analyse why cost grows as a conversation gets longer

---

## Core explanation

### What an LLM is and how it generates text

A **large language model (LLM)** is a neural network with a very large number of **parameters** (numbers learned from data) that takes a sequence of text pieces and outputs a probability for every possible next piece. That is the core computation. Everything that looks like conversation, translation or coding comes from repeating that one step:

1. Convert the input text into a sequence of **tokens** (small text units).
2. Run the model, which gives a probability distribution over its whole vocabulary for the next token.
3. Pick one token from that distribution (how you pick is called **decoding** or **sampling**).
4. Append it to the sequence and go back to step 2 until the model emits a stop token or hits a length limit.

This loop is called **autoregressive generation**. Two consequences matter for you. First, the model does not "look up" an answer by itself; it produces likely continuations, and a likely continuation can be false. Second, each new token needs another pass through the network, so long answers take longer than short ones.

> **Key idea:** A chat is not stored inside the model. The application (or the provider's service on its behalf) supplies the earlier messages again with every request, and the model reads them as part of its input.

### Tokens and BPE tokenisation with a worked count

A model cannot read characters or words directly. A **tokeniser** splits text into tokens from a fixed vocabulary and maps each token to an integer id. Word-level vocabularies fail on new words, names and typos; character-level vocabularies make sequences very long. **Subword** tokenisation sits between: common words become one token, rare words are split into pieces.

**Byte pair encoding (BPE)** is a common way to build such a vocabulary. It was brought into neural machine translation by Sennrich and others in 2015. Training works like this:

1. Start with every word written as a list of characters, with an end-of-word marker (here `_`).
2. Count every pair of adjacent symbols, weighted by how often the word appears.
3. Merge the most frequent pair into a new symbol.
4. Repeat until you have the number of merges you want.

To tokenise new text, you replay the same merges in the same order. Many real tokenisers work on bytes and have tens of thousands of entries or more, but the procedure is the same.

### Why API cost is charged per token

Hosted LLM APIs usually charge by the number of tokens, because tokens are what the hardware processes. **Input tokens** (your instructions, history, documents and question) and **output tokens** (the generated answer) normally have separate prices, and output is usually the more expensive one. Some models also produce internal "thinking" tokens that you may not see but are billed; Google's pricing page, for example, states that its output price includes thinking tokens (as of December 2026). Providers may also offer a cheaper rate for **cached** input that is reused across requests.

A rough planning rule from Google's documentation is that a token is about 4 characters of English, so 100 tokens is roughly 60 to 80 words. This is only an estimate. Code, numbers and many non-English scripts can use noticeably more tokens per word, so measure with the provider's token counter and read the usage figures returned with each response.

## Worked example

Train BPE on a toy corpus where `low` occurs 5 times, `lower` 2, `newest` 6 and `widest` 3. Ties are broken by taking the pair that sorts first.

```python runnable
from collections import Counter

# word -> how often it appears in the toy corpus
corpus = {"low": 5, "lower": 2, "newest": 6, "widest": 3}
words = {tuple(w) + ("_",): n for w, n in corpus.items()}  # "_" marks end of word

def pair_counts(words):
    counts = Counter()
    for symbols, n in words.items():
        for pair in zip(symbols, symbols[1:]):
            counts[pair] += n
    return counts

def merge(symbols, pair):
    out, i = [], 0
    while i < len(symbols):
        if i + 1 < len(symbols) and (symbols[i], symbols[i + 1]) == pair:
            out.append(symbols[i] + symbols[i + 1])
            i += 2
        else:
            out.append(symbols[i])
            i += 1
    return tuple(out)

merges = []
for step in range(1, 7):
    counts = pair_counts(words)
    # highest count wins; ties go to the pair that sorts first
    best = min(counts, key=lambda p: (-counts[p], p))
    merges.append(best)
    print(step, best, counts[best])
    words = {merge(s, best): n for s, n in words.items()}

def encode(word):
    symbols = tuple(word) + ("_",)
    for pair in merges:
        symbols = merge(symbols, pair)
    return list(symbols)

for w in ["newest", "lowest"]:
    print(w, encode(w), len(encode(w)), "tokens")
```

Output:

```text
1 ('e', 's') 9
2 ('es', 't') 9
3 ('est', '_') 9
4 ('l', 'o') 7
5 ('lo', 'w') 7
6 ('e', 'w') 6
newest ['n', 'ew', 'est_'] 3 tokens
lowest ['low', 'est_'] 2 tokens
```

The word `lowest` never appeared in the corpus, yet it splits into two meaningful pieces. That is the strength of subwords.

Now a cost calculation. Suppose input costs 0.5 units and output costs 2.0 units per 1,000 tokens. A chat has a 600 token system prompt, each user question is 100 tokens and each reply is 300 tokens. The application resends the full history every turn.

| Turn | Input tokens | Output tokens | Cost (units) |
| ---- | ------------ | ------------- | ------------ |
| 1    | 700          | 300           | 0.950        |
| 2    | 1100         | 300           | 1.150        |
| 3    | 1500         | 300           | 1.350        |
| 4    | 1900         | 300           | 1.550        |
| 5    | 2300         | 300           | 1.750        |

Turn 1: 700 / 1000 x 0.5 = 0.35 for input, plus 300 / 1000 x 2.0 = 0.60 for output. The five turns cost 6.750 units in total, and turn 5 costs 1.84 times turn 1 even though the question and answer are the same size.

## Common mistakes

- Counting words and calling them tokens. A word can be one token or several.
- Forgetting that the system prompt and chat history are billed again on every call.
- Assuming a model "sees" letters. It sees token ids, which is one reason spelling and character counting tasks can fail.
- Using one model's token count for another. Tokenisers differ between model families.
- Estimating cost from input alone, when long outputs or hidden reasoning tokens may dominate.

## How this is done in industry

Teams set a **maximum output length**, trim or summarise old history, and log the input and output token counts of every call so that cost can be traced to a feature. A typical review looks at cost per user action, not only cost per call. The common failure pattern is quiet cost growth: a developer adds a long policy document to the system prompt, traffic rises, and the bill rises with both. The trade-off is between context (more material often helps quality) and cost and latency. Budgets and alerts in the provider console, plus a per-user cap in your own application, are the usual defences.

## Check yourself

1. Why does a long answer take more time and money than a short one?
2. In BPE training, what decides which pair is merged next?
3. A request has 3,000 input tokens and 500 output tokens at 0.5 and 2.0 units per 1,000. What is the cost?
4. Why might the same sentence cost different amounts with two models?

### Answers

1. Each output token needs another pass through the model, and output tokens are billed, usually at a higher rate.
2. The most frequent adjacent pair in the current corpus, counted with word frequencies. Ties need a fixed rule so that training is repeatable.
3. 3,000 / 1000 x 0.5 = 1.5, plus 500 / 1000 x 2.0 = 1.0, giving 2.5 units.
4. Their tokenisers split text differently and their prices per token differ.

## Do this now

Add the word `lowest` to the toy corpus with count 4 and run the code again. Note which counts and merges change and why. You know it worked when you can point to the changed numbers in the printed output and explain them from the new word.

## Practise it

Use the module quiz, then use the LLM and PaLM Foundation assignment to record the token counts of your own prompts. In the "LLM Lab", the Sampling Lab shows the provider's token counts for each run; compare a short and a long prompt.

## Further study

- Sennrich, Haddow and Birch, [Neural Machine Translation of Rare Words with Subword Units](https://arxiv.org/abs/1508.07909)
- Google, [Gemini API documentation on tokens](https://aistudio.google.com/docs/tokens)
