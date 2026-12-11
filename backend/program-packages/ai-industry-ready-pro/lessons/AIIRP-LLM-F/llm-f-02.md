---

id: llm-f-02
title: Embeddings and similarity
minutes: 60
prerequisites:

- Tokens and tokenisation
- Vectors and basic Python

outcomes:

- Explain what an embedding represents and how it is used
- Calculate dot product and cosine similarity for small vectors
- Compare cosine similarity, dot product and Euclidean distance
- Apply nearest-neighbour search to rank documents for a query

---

## Core explanation

### Embeddings

An **embedding** is a list of numbers (a **vector**) that stands for a piece of data such as a token, sentence, document or image. An embedding model is trained so that things with similar meaning get vectors that are close together. "Reset my password" and "I cannot log in" can end up near each other even though they share few words.

Two kinds are worth keeping apart:

- **Token embeddings** sit inside an LLM: each token id is looked up in a table and becomes a vector, which the later layers update using context.
- **Text embeddings** come from an embedding model and give one vector for a whole sentence or passage. These are what search and retrieval systems store.

Typical embedding vectors have hundreds or thousands of dimensions. Individual dimensions usually have no human meaning; what matters is the geometry, that is, how vectors are placed relative to one another. Vectors from different embedding models live in different spaces and must not be compared. If you change the model, you must embed every stored document again.

### Cosine similarity, dot product and nearest neighbours

Given vectors a and b:

- The **dot product** is the sum of the element-by-element products. It grows when the vectors point the same way and also when they are long.
- The **norm** (length) of a is the square root of the dot product of a with itself.
- **Cosine similarity** is the dot product divided by both norms. It depends only on the angle, so it ignores length. It ranges from -1 (opposite) through 0 (at right angles) to 1 (same direction).
- **Euclidean distance** is the straight-line distance between the two points; smaller means closer.

If vectors are **normalised** to length 1, the dot product equals the cosine similarity, and ranking by smallest Euclidean distance gives the same order as ranking by largest cosine, because the squared distance equals 2 minus 2 times the cosine. Many embedding services return normalised vectors, but check the documentation rather than assume.

**Nearest-neighbour search** finds the k stored vectors closest to a query vector. The exact method compares the query with every stored vector, which costs time in proportion to the number of documents. For large collections, systems use **approximate nearest neighbour (ANN)** indexes such as HNSW (a layered graph) or IVF (vectors grouped into clusters, only some of which are searched). They trade a small loss of recall for a large gain in speed.

Embedding search is not the same as keyword search. Keyword methods such as BM25 reward exact word matches and are strong for codes, names and rare terms; embeddings are strong for paraphrases. Many production systems combine both, which is called **hybrid search**.

## Worked example

The vectors below are hand-made three-number stand-ins, so you can check the arithmetic. A real model would produce much longer ones. The query stands for "I forgot my password".

```python runnable
import math

docs = {
    "reset your password": [0.9, 0.1, 0.0],
    "change login credentials": [0.8, 0.3, 0.1],
    "hostel fee payment": [0.1, 0.9, 0.2],
    "exam timetable": [0.0, 0.2, 0.9],
}
query = [1.0, 0.2, 0.0]  # "I forgot my password"

def dot(a, b):
    return sum(x * y for x, y in zip(a, b))

def norm(a):
    return math.sqrt(dot(a, a))

def cosine(a, b):
    return dot(a, b) / (norm(a) * norm(b))

for text, v in sorted(docs.items(), key=lambda kv: cosine(query, kv[1]), reverse=True):
    print(f"{cosine(query, v):.3f}  dot={dot(query, v):.2f}  {text}")
```

Output:

```text
0.996  dot=0.92  reset your password
0.980  dot=0.86  change login credentials
0.296  dot=0.28  hostel fee payment
0.043  dot=0.04  exam timetable
```

Work the first line by hand. The dot product is 1.0 x 0.9 + 0.2 x 0.1 + 0 x 0 = 0.92. The query norm is the square root of 1.04, about 1.0198. The document norm is the square root of 0.82, about 0.9055. So cosine = 0.92 / (1.0198 x 0.9055) = 0.996. A top-2 search returns the two password documents, even though "change login credentials" shares no word with "I forgot my password".

Now see why length matters. If one document vector were doubled, its dot product with the query would double, but its cosine similarity would not change. With unnormalised vectors the dot product can therefore rank a long vector above a better-matched short one.

Notice also that the third and fourth scores are not zero. A nearest-neighbour search returns the k closest items even when nothing is relevant. You need a **similarity threshold** or a later check to say "nothing found", and the right threshold depends on the embedding model, so choose it by testing on your own data.

## Common mistakes

- Comparing vectors made by different models, or by the same model after an upgrade.
- Treating a cosine score of 0.8 as "80 percent correct". Scores are only comparable within one model and one dataset.
- Assuming similarity means truth or agreement. "The fee is refundable" and "The fee is not refundable" can have very similar vectors.
- Using embeddings for exact identifiers such as roll numbers or error codes, where keyword or database lookup is the right tool.

## How this is done in industry

A typical retrieval pipeline splits documents into chunks, embeds each chunk once, stores vectors with the source text and access metadata in a vector database or a PostgreSQL extension such as pgvector, and embeds each query at run time. Engineers version the embedding model with the index, filter by permissions inside the search, and measure retrieval quality with a small set of questions whose correct passages are known. A common failure pattern is a silent mismatch: the query is embedded with a new model while the index still holds old vectors, and results look plausible but are poor. Another is leaking documents when the permission filter is missing or applied in the wrong place.

## Check yourself

1. What does it mean for two sentences to have embeddings close together?
2. Compute the dot product and cosine similarity of [1, 0] and [1, 1].
3. When do cosine and dot product give the same ranking?
4. Why do large systems use approximate rather than exact search?

### Answers

1. The embedding model judged them similar in meaning or use, which does not guarantee they agree or are correct.
2. The dot product is 1. The norms are 1 and the square root of 2, so cosine is 1 / 1.414 = 0.707.
3. When all vectors are normalised to length 1, since the dot product then equals the cosine.
4. Exact search compares the query with every vector, which is too slow for very large collections; ANN returns most of the right results far faster.

## Do this now

Change the query in the code to [0.1, 1.0, 0.1] and predict the top result before you run it. Then double the "exam timetable" vector and compare the ranking by cosine and by dot product. You know it worked when your prediction matches, and you can explain why only the dot product changed.

## Practise it

In the "LLM Lab", open the RAG Lab. Its retrieval ranks passages by keyword scoring (BM25), not embeddings, so try a paraphrased question and an exact-word question and note which succeeds. Record the difference in your notes for the LLM and PaLM Foundation assignment.

## Further study

- Reimers and Gurevych, "Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks" (research paper)
- Documentation of pgvector, the vector similarity extension for PostgreSQL
