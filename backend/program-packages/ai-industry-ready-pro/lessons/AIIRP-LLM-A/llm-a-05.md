---

id: llm-a-05
title: Advanced RAG
minutes: 90
prerequisites:

- Basic RAG with chunking, embeddings and vector search
- Python lists and sets

outcomes:

- Apply query rewriting, decomposition and rank fusion to improve retrieval
- Compare standard RAG, GraphRAG and agentic RAG for a given question type
- Calculate faithfulness, context precision and context recall
- Diagnose whether a bad answer is a retrieval fault or a generation fault

---

## Core explanation

### Query rewriting and multi-hop retrieval

Basic RAG (retrieval-augmented generation) embeds the user's words and fetches the nearest chunks. That fails when the words are a poor search query. Four repairs:

- **Rewriting**: turn "what about for contract staff?" into a standalone question using the conversation.
- **Expansion**: generate a few paraphrases or likely terms, search each and merge.
- **HyDE**: write a hypothetical answer and search with its embedding, since it resembles a document more than a question does. The fake answer is never shown, and a wrong one can steer retrieval wrongly.
- **Decomposition**: split "Which manager approves travel for the team that owns the billing service?" into who owns billing, then who approves that team's travel.

The last is **multi-hop retrieval**: the second query depends on the first result, so it cannot be issued in advance. Each hop multiplies the error rate. If each hop retrieves correctly with probability 0.9, three hops give about 0.73.

Combine **keyword search** (BM25, good for codes and names) with **vector search** (good for meaning). Their scores are on different scales, so merge by rank. **Reciprocal rank fusion** gives each document `score = sum over lists of 1 / (k + rank)`, with _k_ often 60. Then a **reranker**, a model that reads the query and a chunk together, reorders the top few dozen. It is more accurate than comparing separate embeddings and too slow for the whole corpus.

Apply access control **inside** the retrieval query, by filtering on the user's permissions. Filtering after the model has read the text is too late.

### GraphRAG and agentic RAG

Some questions have no single relevant chunk: "What are the recurring causes of complaints this year?". **GraphRAG** (the Microsoft Research method) uses a model to extract an entity graph from the corpus, groups related entities into communities and writes a summary of each in advance. A global question is answered from many community summaries in a map step and combined in a reduce step. It helps corpus-wide and relationship questions. It costs many model calls to index, the extraction can be wrong, and the index must be refreshed as documents change.

**Agentic RAG** lets a model decide what to search, where, and whether the evidence is enough, looping as in an agent. It suits multi-hop and multi-source questions. It brings the agent problems: variable cost, loops, and a retrieved document that tries to issue instructions.

| Question                     | Good first choice            |
| ---------------------------- | ---------------------------- |
| Fact in one policy document  | Hybrid search and reranker   |
| Fact chain across documents  | Decomposition or agentic RAG |
| Themes across a whole corpus | GraphRAG                     |
| Exact count or total         | A database query, not RAG    |

### RAG evaluation metrics: faithfulness, answer relevance, context precision and recall

Measure retrieval and generation separately. The definitions below follow the Ragas library's style; other tools define the names differently, so state yours.

- **Faithfulness** = claims in the answer supported by the retrieved context / all claims in the answer. It does not say the answer is correct: a faithful answer from an outdated document is faithfully wrong.
- **Answer relevance**: does the answer address the question? One method generates questions from the answer and compares them with the original. It does not check truth.
- **Context recall** = claims in the reference answer that the context supports / all claims in the reference. Low recall means evidence was not retrieved.
- **Context precision@K** = the average of precision@k over the ranks _k_ that hold a relevant chunk. It rewards putting relevant chunks first.

A judge model usually decides "supported" and "relevant", so check the judge against human labels on a sample.

Diagnose in order: if recall is low, fix chunking, search or the query. If recall is high and faithfulness low, fix the prompt, the model or the amount of noise. If both are high and users still complain, look at relevance, or at whether the documents themselves are right.

## Worked example

Two searches return ranked lists for a fictional HR question. We fuse them, then score some rankings.

```python runnable
keyword = ["D7", "D2", "D9", "D4"]
vector = ["D2", "D5", "D7", "D1"]

def rrf(lists, k=60):
    score = {}
    for ranking in lists:
        for rank, doc in enumerate(ranking, start=1):
            score[doc] = score.get(doc, 0) + 1 / (k + rank)
    return sorted(score.items(), key=lambda kv: -kv[1])

for doc, s in rrf([keyword, vector])[:4]:
    print(doc, round(s, 5))

def precision_at_k(relevance):
    hits, total = 0, 0.0
    for k, rel in enumerate(relevance, start=1):
        if rel:
            hits += 1
            total += hits / k
    return total / hits if hits else 0.0

print("good order", round(precision_at_k([1, 1, 0, 0, 0]), 3))
print("bad order ", round(precision_at_k([0, 0, 0, 1, 1]), 3))
print("mixed     ", round(precision_at_k([1, 0, 1, 0, 0]), 3))
print("faithfulness", 3 / 4, "context recall", round(2 / 3, 3))
```

Output:

```text
D2 0.03252
D7 0.03227
D5 0.01613
D9 0.01587
good order 1.0
bad order  0.325
mixed      0.833
faithfulness 0.75 context recall 0.667
```

D2 wins because it is near the top of both lists. The same two relevant chunks score 1.0 when ranked first and 0.325 when ranked last, so the metric measures ordering. The last line is the hand arithmetic for an answer with 3 supported claims of 4, and a reference with 2 supported claims of 3.

Now a trace to read:

```text
question : "Can an intern claim travel by auto-rickshaw?"
retrieved: [HR-12 §3 travel for employees], [HR-30 §1 canteen]
answer   : "Yes, interns may claim up to the employee limit."
reference: "Interns claim travel only with prior written approval (HR-12 §5)."
```

HR-12 §5 was not retrieved, so context recall is 0 for the key claim: a retrieval fault. The answer also asserts something the retrieved text never says (it speaks of employees, not interns), so faithfulness fails too. Fix retrieval first, and instruct the model to say when the context does not cover the case.

## Common mistakes

- Tuning the prompt when the evidence never reached the model.
- Reporting one blended "RAG score" that hides which half failed.
- Using GraphRAG for simple fact lookup, paying a large indexing cost for nothing.
- Evaluating only questions that have answers. Include unanswerable ones and count correct refusals.
- Merging raw BM25 and cosine scores by adding them.
- Forgetting that deleted or superseded documents stay in the index until you remove them.

## How this is done in industry

A team keeps a golden set of real questions with reference answers and the source passages, owned by someone who knows the domain. Each change to chunking, embedding model, reranker or prompt is run against it, with metrics per question type. Changing the embedding model means re-embedding the whole corpus, so it is planned like a data migration with the old index kept until the new one passes.

In production, answers cite sources the user can open, and low retrieval scores lead to "I could not find this" with a contact. A typical failure pattern is **index drift**: the document system is updated, the ingestion job fails silently, and users receive last year's policy with full confidence. Monitor the age of the newest ingested document and the count of failures.

## Check yourself

1. Why use rank-based fusion?
2. Faithfulness is 1.0 but the answer is wrong. How can that be?
3. Which approach suits "list the main risk themes across 5,000 audit notes"?

### Answers

1. Keyword and vector scores have unrelated scales. Ranks are comparable without calibration.
2. Every claim is supported by the retrieved text, but the text itself is outdated, wrong or irrelevant to the user's case.
3. GraphRAG or another map and reduce summarisation, because no small set of chunks contains the answer.

## Do this now

Add a third ranked list `["D5", "D2"]` to the fusion call and rerun. Check that D5 rises and explain why from the formula. Then compute precision@K for relevance `[0, 1, 1]` by hand and confirm it with the function.

## Practise it

Use the "LLM Lab" RAG Lab to compare retrieval settings on the same questions, and apply the metrics in the LLM Advanced assignment.

## Further study

- [From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130)
- [Ragas documentation: faithfulness](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/faithfulness/)
- [Ragas documentation: context precision](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/context_precision/)
