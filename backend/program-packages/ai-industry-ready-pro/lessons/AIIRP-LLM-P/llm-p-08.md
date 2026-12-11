---

id: llm-p-08
title: "Vector databases and indexing"
minutes: 75
prerequisites:

- Embeddings and cosine distance
- SQL

outcomes:

- Compare HNSW and IVF indexes in build cost, memory and recall
- Write PostgreSQL and pgvector queries with metadata filters
- Diagnose why a filtered approximate search returns too few results
- Evaluate whether PostgreSQL is enough or a separate vector database is needed

---

## Core explanation

### HNSW and IVF indexes

**Exact** nearest neighbour search compares the query with every vector: perfect recall, cost growing linearly with size. An **approximate nearest neighbour (ANN)** index looks at part of the data and accepts missing some true neighbours. **Recall** is the share of true neighbours that it returns.

**HNSW** (Hierarchical Navigable Small World) builds layers of a proximity graph. A search starts in a sparse top layer, moves greedily towards the query and drops to denser layers. Main knobs: `m` (links per node), `ef_construction` (effort while building) and `ef_search` (candidates kept while searching: higher means better recall and slower queries).

**IVF** (inverted file) clusters the vectors into `lists`, and a query scans only the nearest `probes` lists. Build it **after** loading data, because the clusters are learned from it. In pgvector it is called IVFFlat.

|                          | HNSW           | IVFFlat             |
| ------------------------ | -------------- | ------------------- |
| Build time and memory    | Higher         | Lower               |
| Speed at equal recall    | Usually better | Usually lower       |
| Data needed before build | None           | Yes, for clustering |
| Tune at query time       | ef_search      | probes              |

### pgvector and metadata filters

**pgvector** is a PostgreSQL extension that adds a `vector` type and distance operators: `<->` Euclidean (L2), `<=>` cosine distance, `<#>` negative inner product. Check the version you have; the project README describes HNSW defaults of m = 16, ef_construction = 64 and ef_search = 40, and a 2,000-dimension limit for indexing the `vector` type (higher with `halfvec`).

```sql docs
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE chunks (
  id bigserial PRIMARY KEY,
  tenant_id int NOT NULL,
  doc_version int NOT NULL,
  body text NOT NULL,
  embedding vector(768) NOT NULL
);
CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops);
SELECT id, body, embedding <=> $1 AS distance
  FROM chunks
 WHERE tenant_id = $2
 ORDER BY embedding <=> $1
 LIMIT 5;
```

**Metadata filters** (tenant, date, language, access group) interact badly with ANN indexes. The index returns candidates first and the `WHERE` clause removes some, so a very selective filter can return fewer than the requested rows. Remedies described by pgvector include: a normal B-tree index on the filter column (exact search over a small subset), partial indexes for a few filter values, partitioning for many, and **iterative index scans** (`hnsw.iterative_scan`), which keep scanning until enough rows match. Access control belongs in the `WHERE` clause or row-level security, never in the prompt.

### When PostgreSQL is enough

PostgreSQL with pgvector is often enough when your data already lives there, the collection is modest (thousands to a few million vectors on suitable hardware), you want transactions, joins, backups and row-level security in one place, and your latency target is met. A document and its vectors update atomically, so no second system drifts.

A dedicated vector database can be justified when you need very large scale with sharding, very high query rates, special index types or quantisation options, or when index builds would hurt your main database. These are measured claims: load your data volume, run your queries and compare recall and p95 latency. Product names and features change quickly, so check current documentation.

Before choosing an index, write down the number of vectors, their dimension, how often they change, which metadata filters every query applies and the recall the product needs. Then compare the approximate index with an exact search on a sample of real queries, because recall cannot be judged from latency alone. Filters deserve their own test: a very selective filter can leave an approximate search with fewer results than requested. For a multi-tenant product the tenant filter is a security boundary and must never depend on the index.

## Worked example

pgvector may not be installed, but you can see the effect that indexes trade away with a small simulation: exact cosine search over a few hundred vectors against searching only the nearest of several clusters, which is the idea behind IVF.

```python runnable
import math, random

rng = random.Random(1)
def unit():
    v = [rng.gauss(0, 1) for _ in range(8)]
    n = math.sqrt(sum(x * x for x in v))
    return [x / n for x in v]

data = [unit() for _ in range(600)]
centroids = [unit() for _ in range(12)]
dot = lambda a, b: sum(x * y for x, y in zip(a, b))

lists = {}
for i, v in enumerate(data):
    best = max(range(12), key=lambda c: dot(v, centroids[c]))
    lists.setdefault(best, []).append(i)

queries = [unit() for _ in range(100)]
for probes in (1, 3, 6, 12):
    found = scanned = 0
    for q in queries:
        truth = set(sorted(range(600), key=lambda i: -dot(q, data[i]))[:5])
        near = sorted(range(12), key=lambda c: -dot(q, centroids[c]))[:probes]
        cand = [i for c in near for i in lists.get(c, [])]
        got = set(sorted(cand, key=lambda i: -dot(q, data[i]))[:5])
        found += len(truth & got)
        scanned += len(cand)
    print(f"probes={probes:2d}  recall@5={found / 500:.2f}  vectors scanned per query={scanned / 100:.0f}")
```

Output:

```text
probes= 1  recall@5=0.48  vectors scanned per query=53
probes= 3  recall@5=0.85  vectors scanned per query=154
probes= 6  recall@5=0.97  vectors scanned per query=297
probes=12  recall@5=1.00  vectors scanned per query=600
```

More probes means higher recall and more work. With all 12 lists the result equals exact search. The centroids here are random, whereas a real IVF learns them from the data, which gives better lists.

A filtered case: with 1,000,000 vectors and a tenant owning 0.1 percent of them, a search that fetches 40 candidates before filtering expects about 40 x 0.001 = 0.04 matching rows, so most queries would return nothing. An exact scan of the tenant's 1,000 rows through a B-tree index is both correct and fast.

## Common mistakes

- Building IVFFlat on an empty or tiny table.
- Forgetting that the operator in the query must match the index's operator class.
- Choosing an index without measuring recall against exact search.
- Mixing embeddings of different models or dimensions.
- Filtering by tenant only after retrieval.

## How this is done in industry

Teams measure recall against exact results on a sample, pick the lowest `ef_search` or `probes` that meets the target, and watch build time and memory. Embedding dimension is a cost: larger vectors take more storage and time.

A failure pattern: search works in testing with one customer, then a small customer in a shared table starts getting empty results because the filter removes almost all candidates. Testing with a skewed tenant size finds it early.

## Check yourself

1. What does raising `ef_search` do?
2. Why build IVFFlat after loading data?
3. Which operator is cosine distance in pgvector?
4. Why can a selective filter return too few rows?

### Answers

1. It raises recall and query time by keeping more candidates.
2. Its lists are clusters learned from the existing vectors.
3. `<=>`.
4. The index returns a limited candidate set which the filter then reduces.

## Do this now

Change the simulation to 40 clusters and probes 1, 5 and 10. It worked if you can say how recall and scanned vectors changed compared with 12 clusters.

## Practise it

Write the retrieval storage design of the LLM Practitioner assignment: table, filter columns, index type and how you would measure recall.

## Further study

- Malkov and Yashunin, "Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs".
- [pgvector README](https://github.com/pgvector/pgvector).
