---

id: gen-a-05
title: Synthetic data generation
minutes: 90
prerequisites:

- Evaluation harnesses and CI for prompts
- Basic probability and Python

outcomes:

- Design a synthetic data pipeline with a specification, generation, filtering and review
- Apply coverage grids and deduplication to control diversity and balance
- Diagnose pitfalls such as leakage, bias amplification, model collapse and privacy risk
- Evaluate whether synthetic data is fit for a stated purpose

---

## Core explanation

**Synthetic data** is data produced by a program or a model instead of being observed. It is used to build evaluation sets when real logs are scarce or sensitive, to cover rare cases, to create test fixtures, and to augment training data. Its quality is bounded by your specification and by what the generator knows. It is a way to **express** a distribution you have decided on, not a way to discover the true one.

### Synthetic data generation

Four methods, often mixed:

| Method               | Good for                | Weakness                 |
| -------------------- | ----------------------- | ------------------------ |
| Rules and templates  | Exact labels, formats   | Repetitive wording       |
| Statistical sampling | Tabular shapes          | Misses real correlations |
| Model generation     | Varied natural language | Errors, bias, sameness   |
| Perturbation         | Robustness tests        | Needs a seed example     |

A sound pipeline has five stages.

1. **Specify**: the purpose, the schema, the label definitions and the **coverage grid**. A grid lists dimensions and values, for example intent (refund, tracking, complaint), language (English, Hinglish, Tamil), and difficulty (clear, ambiguous, adversarial). The product of the dimensions is the number of cells.
2. **Generate** per cell, not "give me 500 examples". Pass the cell, a few diverse seeds and the label definition. Ask for the label first and then the text that has it, so the label follows from the instruction rather than from a later guess.
3. **Filter** automatically: schema validity, length, banned content, duplicates, near-duplicates, and consistency (does a second check agree with the label?).
4. **Review** a sample by a person, per cell, and record the accept rate.
5. **Version** the result with its generator model, prompt, seed, date and filter settings, and mark every row as synthetic.

**Near-duplicate detection** can start simply. Break text into word **shingles** (overlapping n-grams) and compare sets with **Jaccard similarity**: the size of the intersection divided by the size of the union. Embedding similarity catches paraphrases that shingles miss. Set the threshold by looking at pairs near it.

**Label noise** matters: if 8 % of labels are wrong, an evaluation score cannot be trusted beyond that, and a model trained on them learns the errors. Estimate the noise rate by having a person re-label a random sample, and report it.

### Pitfalls of synthetic data

- **Low diversity**: models prefer typical phrasings. A thousand rows may contain thirty ideas. Measure unique openings, vocabulary and near-duplicate rate.
- **Bias amplification**: the generator's assumptions about names, roles, regions or dialects are reproduced and multiplied. Slice the output and compare with a target.
- **Hallucinated facts**: invented policy numbers or product features end up as "ground truth". Ground generation in supplied source text and check each fact against it.
- **Leakage**: if the generator saw the test set, or seeds came from it, the evaluation is inflated. Split seeds before generating, and keep the test set from real, held-out data where possible.
- **Self-grading**: the same model family that writes the data and grades it can share blind spots, which inflates scores.
- **Model collapse**: training repeatedly on a model's own output tends to lose the rare tails of the original distribution. A 2024 Nature paper by Shumailov and others studies this. Keeping real data in every training mix is the usual mitigation.
- **Privacy**: data generated from real records can reproduce them, especially for rare people or values. "Synthetic" is not the same as anonymous. Do not put production personal data into a prompt without a lawful basis, and test outputs for copied identifiers.
- **Licence and terms**: some providers restrict using outputs to train competing models. Check the terms before building a training set.

> **Warning:** A synthetic evaluation set tells you how a system handles the cases you imagined. Real users will do something else. Keep adding real, consented failures.

## Worked example

A coverage grid of 3 intents, 3 languages and 3 difficulty levels has 27 cells. For a set of 540 rows, that is 20 per cell. If one cell gets 3 rows, its pass rate is nearly meaningless: one failure moves it by 33 points.

```python runnable
from itertools import product

grid = list(product(["refund", "track", "complaint"], ["en", "hinglish", "ta"],
                    ["clear", "ambiguous", "adversarial"]))
target = 540 // len(grid)
print("cells:", len(grid), "target per cell:", target)

have = {c: target for c in grid}
have[("complaint", "ta", "adversarial")] = 3
have[("refund", "hinglish", "ambiguous")] = 11
gaps = sorted((n, c) for c, n in have.items() if n < target)
for n, c in gaps:
    print(c, "has", n, "needs", target - n)
```

```text
cells: 27 target per cell: 20
('complaint', 'ta', 'adversarial') has 3 needs 17
('refund', 'hinglish', 'ambiguous') has 11 needs 9
```

Next, near-duplicate removal with word shingles. Rows are kept only if their similarity to every kept row is below 0.5.

```python runnable
def shingles(text, n=2):
    words = text.lower().replace("?", "").split()
    return {tuple(words[i:i + n]) for i in range(max(1, len(words) - n + 1))}

def jaccard(a, b):
    return len(a & b) / len(a | b)

rows = ["Where is my order number 41",
        "Where is my order number 77",
        "My parcel has not arrived and it is a week late",
        "where is my order number 41?"]
kept = []
for text in rows:
    best = max((jaccard(shingles(text), shingles(k)) for k in kept), default=0.0)
    print(f"{best:.2f} {'drop' if best >= 0.5 else 'keep'}  {text}")
    if best < 0.5:
        kept.append(text)
print("kept", len(kept))
```

```text
0.00 keep  Where is my order number 41
0.67 drop  Where is my order number 77
0.00 keep  My parcel has not arrived and it is a week late
1.00 drop  where is my order number 41?
kept 2
```

The second row differs from the first only in the order number and is dropped at 0.67; the fourth is identical after lower-casing. Whether the second should be dropped depends on purpose: for testing number extraction it is a useful variant, so choose the filter for the purpose.

Fitness check: a team measures a model judge at 95 % on synthetic complaints and 71 % on 200 real, anonymised complaints. The 24-point gap says the synthetic text is cleaner and shorter than reality. The right response is to report the real number and revise the generator using error categories from the real set (typos, mixed languages, several issues in one message).

## Common mistakes

- Generating one large batch with one prompt and calling it a dataset.
- Seeding the generator with examples from the test set.
- Keeping no record of which model and prompt produced the rows.
- Believing synthetic data is automatically anonymous.
- Reporting scores on synthetic data as if they were measured on users.
- Fixing imbalance by duplicating rare rows, which adds no new information.

## How this is done in industry

Teams treat datasets as code: a specification file, a generation script, automated checks in CI and a datasheet that states purpose, sources, known gaps and permitted uses. Domain experts review samples, particularly for banking, health or legal content. For training augmentation, an experiment compares real-only against real-plus-synthetic on a **real** held-out set; if the synthetic data does not move that number, it is not helping.

A common failure pattern: a classifier trained mostly on model-written complaints does well in tests and fails in production because real customers write short, angry, mixed-language messages with no punctuation. Collecting even a few hundred consented real examples early prevents months of wasted effort.

Cost and effort are not zero. Generation is cheap compared with review; budget for the reviewers, since unreviewed volume mostly adds noise.

## Check yourself

1. Why generate per grid cell rather than in one request?
2. Two sentences share 6 shingles; the union has 10. What is the Jaccard similarity?
3. Why can synthetic data still expose a real person?
4. What experiment shows whether augmentation helped?

### Answers

1. It forces coverage of every combination and stops the generator from collapsing onto typical cases.
2. 6/10 = 0.6.
3. A generator conditioned on real records can reproduce details of rare individuals; synthetic does not mean anonymous.
4. Compare models trained with and without the synthetic rows on the same real held-out set.

## Do this now

Add a fourth dimension (channel: chat, email) to the grid and print the new cell count and per-cell target for 540 rows. You know it works when the output shows 54 cells and 10 per cell.

## Practise it

Write synthetic test inputs for a **Prompt Arena** challenge, then check them with the challenge's tests. This feeds the evaluation part of your Generative AI and Prompt Engineering Advanced assignment.

## Further study

- Shumailov and others, "AI models collapse when trained on recursively generated data", Nature, 2024 (search the title)
- NIST AI 600-1, Generative AI Profile, sections on data privacy and harmful bias [PDF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
- Digital Personal Data Protection Rules, 2025, from the Ministry of Electronics and Information Technology (official gazette text)
