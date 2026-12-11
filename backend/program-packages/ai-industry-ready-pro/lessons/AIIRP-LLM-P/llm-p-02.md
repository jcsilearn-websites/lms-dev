---

id: llm-p-02
title: "Retrieval: BM25, dense, hybrid and reranking"
minutes: 75
prerequisites:

- Embeddings and cosine similarity
- RAG ingestion and chunking

outcomes:

- Compare BM25 keyword retrieval with dense embedding retrieval
- Apply reciprocal rank fusion to combine two ranked lists
- Explain where a reranker sits in a retrieval pipeline and what it costs
- Calculate hit@k, MRR and nDCG for a ranked result list

---

## Core explanation

### BM25 and dense retrieval

**BM25** is a keyword ranking function. It scores a document for a query by adding, for each query word, three effects: rare words count more (inverse document frequency, IDF), repeated words count more but with diminishing returns, and long documents are penalised. The usual form for one term is:

`idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * dl / avgdl))`

Here `tf` is the count of the term in the document, `dl` the document length, `avgdl` the average length, and `k1` and `b` are tuning constants (often about 1.2 to 2.0 and 0.75).

**Dense retrieval** embeds the query and every chunk as vectors and returns the nearest ones. It can match "reimbursement" with "money back" although no word is shared.

|                                   | BM25              | Dense      |
| --------------------------------- | ----------------- | ---------- |
| Exact codes, names, error numbers | Strong            | Often weak |
| Paraphrases and synonyms          | Weak              | Strong     |
| Needs a model to index            | No                | Yes        |
| Explainable                       | Yes, word by word | Hard       |

PostgreSQL's built-in `ts_rank` and `ts_rank_cd` are not BM25: the PostgreSQL 17 documentation says its ranking functions use no global information, so there is no IDF. They are still useful, but do not call them BM25.

### Hybrid retrieval and reciprocal rank fusion

**Hybrid retrieval** runs both and merges the results. You cannot simply add the scores, because a BM25 score of 7 and a cosine similarity of 0.82 are on different scales. **Reciprocal rank fusion (RRF)** uses only ranks:

`RRF(d) = sum over lists of 1 / (k + rank of d in that list)`

The constant k damps the influence of the very top ranks. The 2009 paper that introduced RRF used k = 60 and reported that the exact choice was not critical. A document absent from a list contributes nothing from that list.

### Reranking

A **reranker** is a second, slower model that reads the query and one candidate together and scores how well that candidate answers it. A common design is a **cross-encoder**: unlike embeddings, which encode query and document separately, it sees both at once and judges more precisely. Because it must run once per candidate, you apply it only to a short list: retrieve 50 candidates, rerank them, keep 5.

The trade-off is latency and cost against quality. A reranker cannot recover a passage that the first stage did not return, so first check that the right chunk is in the top 50.

### hit@k, MRR and nDCG

To compare retrievers you need questions with known relevant chunks.

- **hit@k**: the share of questions with at least one relevant chunk in the top k.
- **Reciprocal rank**: 1 divided by the position of the first relevant result (0 if none). **MRR** is its mean over questions.
- **nDCG@k**: for graded relevance (say 0, 1, 2). DCG sums `gain / log2(position + 1)`; dividing by the DCG of the ideal ordering gives a number from 0 to 1. (Some libraries use `2^gain - 1` as the gain, so state which you use.)

hit@k ignores position inside the top k. MRR looks only at the first relevant result. nDCG rewards putting the most relevant results highest.

## Worked example

Four tiny documents and a query, scored with BM25, then fused with an assumed dense ranking.

```python runnable
import math

docs = {
    "d1": "refund of hostel fee within fifteen days",
    "d2": "mess fee is billed monthly",
    "d3": "money back is not given for the caution deposit",
    "d4": "library fine for late books",
}
query = "hostel fee refund"
toks = {d: t.split() for d, t in docs.items()}
N = len(toks)
avgdl = sum(len(t) for t in toks.values()) / N

def bm25(q, doc, k1=1.5, b=0.75):
    score = 0.0
    for term in q.split():
        n = sum(term in t for t in toks.values())
        if n == 0:
            continue
        idf = math.log((N - n + 0.5) / (n + 0.5) + 1)
        tf = toks[doc].count(term)
        score += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len(toks[doc]) / avgdl))
    return score

scores = {d: bm25(query, d) for d in docs}
keyword = sorted(docs, key=lambda d: -scores[d])
keyword = [d for d in keyword if scores[d] > 0]
print("BM25:", [(d, round(scores[d], 3)) for d in keyword])

dense = ["d3", "d1", "d2"]   # assumed output of an embedding search

def rrf(lists, k=60):
    out = {}
    for ranking in lists:
        for rank, d in enumerate(ranking, 1):
            out[d] = out.get(d, 0) + 1 / (k + rank)
    return sorted(out.items(), key=lambda x: -x[1])

fused = rrf([keyword, dense])
print("RRF :", [(d, round(s, 5)) for d, s in fused])
```

Output:

```text
BM25: [('d1', 2.997), ('d2', 0.773)]
RRF : [('d1', 0.03252), ('d2', 0.032), ('d3', 0.01639)]
```

`d1` is first by BM25 and second by dense search, so it wins the fusion. `d3` is about "money back" and shares no word with the query, so BM25 misses it while the dense list finds it.

Now evaluate a ranking. Suppose the system returned five chunks with relevance grades 0, 2, 0, 1, 0, and the relevant chunks for this question are those two.

```python runnable
import math

grades = [0, 2, 0, 1, 0]   # relevance of results 1 to 5
k = 5
hit = any(g > 0 for g in grades[:k])
rr = next((1 / i for i, g in enumerate(grades, 1) if g > 0), 0)

def dcg(gs):
    return sum(g / math.log2(i + 1) for i, g in enumerate(gs, 1))

ideal = sorted(grades, reverse=True)
print("hit@5 =", int(hit))
print("reciprocal rank =", rr)
print("DCG =", round(dcg(grades), 4), " ideal DCG =", round(dcg(ideal), 4))
print("nDCG@5 =", round(dcg(grades) / dcg(ideal), 4))
```

Output:

```text
hit@5 = 1
reciprocal rank = 0.5
DCG = 1.6925  ideal DCG = 2.6309
nDCG@5 = 0.6433
```

The first relevant result is at position 2, so the reciprocal rank is 0.5. The ideal order would place grade 2 first and grade 1 second.

> **Note:** The ideal DCG here uses the grades of the returned list. In a real evaluation it must be built from all known relevant chunks, otherwise a retriever that misses a relevant chunk is not penalised.

## Common mistakes

- Adding raw BM25 and cosine scores.
- Reranking a list that never contained the answer.
- Reporting one average over all questions without looking at the failures by type (codes, paraphrases, multi-part).
- Lowercasing and tokenising the query differently from the documents.
- Quoting a metric without k, or without saying which gain formula was used.

## How this is done in industry

Search teams keep a small labelled set of real questions, often 50 to a few hundred, and run it whenever the chunking, embedding model or ranking changes. Hybrid retrieval plus a reranker is a common production default for enterprise documents, because users type product codes and clause numbers that embeddings handle poorly. Latency budgets decide the candidate count: reranking 200 chunks may not fit a chat interface.

A frequent failure pattern is a team switching embedding models because a public leaderboard says one is better, without testing on their own documents. Domain vocabulary and languages differ, so only your own test set settles it.

## Check yourself

1. Why can BM25 beat dense retrieval for the query "error E-4021"?
2. Why does RRF use ranks instead of scores?
3. A question's first relevant result is at position 4. What is its reciprocal rank?
4. What is the one thing a reranker cannot do?

### Answers

1. The code is a rare exact token with high IDF; an embedding may treat it as noise or confuse it with similar codes.
2. Scores from different retrievers are on unrelated scales, while ranks are comparable.
3. 1/4 = 0.25.
4. It cannot return a passage that the first stage did not retrieve.

## Do this now

In the first code block change the query to "caution deposit money back" and predict the BM25 order before running it. It worked if your prediction matches the printed list or you can say which term caused the difference.

## Practise it

In the LLM Lab, RAG Lab, evaluate top-k values 1, 3 and 8 and record hit scores. The lab retrieves with keywords, so write down two questions that you expect dense retrieval to fix. Then build the retrieval step of the LLM Practitioner assignment.

## Further study

- Cormack, Clarke and Buettcher, "Reciprocal Rank Fusion outperforms Condorcet and individual rank learning methods", SIGIR 2009.
- [PostgreSQL 17 documentation on controlling text search](https://www.postgresql.org/docs/17/textsearch-controls.html).
