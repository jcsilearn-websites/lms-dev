---

id: llm-p-01
title: "RAG end to end: ingestion and chunking"
minutes: 75
prerequisites:

- Tokens, embeddings and the context window (Foundation level)
- Basic Python

outcomes:

- Explain the offline and online stages of a retrieval-augmented generation system
- Design an ingestion pipeline that preserves source, version and access information
- Apply a chunking strategy with overlap and calculate the number of chunks it produces
- Diagnose whether a wrong answer was caused by ingestion, chunking or generation

---

## Core explanation

### RAG architecture end to end

**Retrieval-augmented generation (RAG)** answers a question by first finding relevant text in your own documents and then asking a language model to answer from that text. The model's weights do not change. What changes is the input.

A RAG system has two paths that run at different times:

| Path               | When                  | Steps                                    |
| ------------------ | --------------------- | ---------------------------------------- |
| Indexing (offline) | When documents change | Load, clean, chunk, embed, store         |
| Query (online)     | On every question     | Retrieve, rerank, build prompt, generate |

On the query path the system embeds the question (or runs a keyword search, or both), picks the top few chunks, places them in the prompt with an instruction such as "answer only from the sources, cite the source number, say so if the answer is absent", and returns the answer with citations.

Two consequences follow. First, an answer can only be as good as the retrieved text: a model cannot quote a passage it was never given. Second, retrieved text is **untrusted input**. A document may contain sentences that look like instructions. Keep documents inside clearly marked blocks in the user turn, never in the system instruction, and never let a document grant itself permissions.

### Document ingestion

**Ingestion** turns files into clean text plus metadata. Typical problems:

- PDFs with two columns, where extraction interleaves the columns.
- Page headers and footers repeated into every chunk.
- Tables flattened into a stream of numbers that lose their column names.
- Scanned pages that need optical character recognition (OCR), which introduces errors.
- Duplicate or outdated versions of the same policy.

A good pipeline records, for every document, a stable source identifier, title, version or effective date, section path, language, and **who may read it**. Access rules must be applied when retrieving, not left to the model. If a student's question retrieves a staff-only salary circular, the leak has already happened.

Make ingestion **idempotent**: compute a hash of each file's content, skip unchanged files, and when a file changes, delete its old chunks before inserting new ones. Otherwise the index slowly fills with stale copies, and the system quotes last year's rule.

> **Warning:** Personal data in documents (names, phone numbers, Aadhaar numbers) is still personal data after you chunk and embed it. Decide what may be indexed before you index it, in line with your organisation's policy and the DPDP Act 2023.

### Chunking strategies and metadata

A **chunk** is the unit that gets retrieved. Too large and it mixes several topics, which dilutes the match and wastes context; too small and it loses the surrounding meaning ("it must be paid within 15 days" without saying what "it" is).

| Strategy                      | How it splits                | Good for            | Weakness            |
| ----------------------------- | ---------------------------- | ------------------- | ------------------- |
| Fixed size                    | Every N characters or tokens | Quick baseline      | Cuts sentences      |
| Sentence or paragraph packing | Whole units up to N          | Prose, policies     | Uneven sizes        |
| Structure aware               | By headings, clauses, rows   | Manuals, legal text | Needs a good parser |
| Semantic                      | Where topic similarity drops | Mixed documents     | Extra cost, tuning  |

**Overlap** repeats the end of one chunk at the start of the next, so a fact that sits on a boundary appears whole in at least one chunk. Overlap costs storage and may return near-identical chunks.

**Metadata** travels with each chunk: source, section heading, page, version, access group. A useful trick is to prefix the chunk text with its heading path, for example `Hostel Rules > Fees > Refunds`, so a bare sentence keeps its context.

Choose sizes by measurement, not habit. Typical starting points are a few hundred tokens with 10 to 20 percent overlap, then adjust against a test set.

## Worked example

A fictional college, Meghdoot Institute, indexes its fee rules. The text is split into whole sentences packed up to a maximum number of characters, with the last sentences repeated as overlap.

```python runnable
import re

text = (
    "Hostel fees are paid per semester. "
    "A refund is allowed within 15 days of joining. "
    "The refund excludes the caution deposit. "
    "Mess charges are billed monthly. "
    "Late payment attracts a fine of 50 rupees per day. "
    "The fine is capped at 1000 rupees."
)

def chunks(text, size, overlap_sentences):
    sentences = re.split(r"(?<=\.)\s+", text.strip())
    out, current = [], []
    for s in sentences:
        if current and len(" ".join(current + [s])) > size:
            out.append(" ".join(current))
            current = current[-overlap_sentences:] if overlap_sentences else []
        current.append(s)
    out.append(" ".join(current))
    return out

for overlap in (0, 1):
    result = chunks(text, 100, overlap)
    print("overlap", overlap, "->", len(result), "chunks")
    for i, c in enumerate(result, 1):
        print(f"  [{i}] {len(c):3d} chars: {c}")
```

Output:

```text
overlap 0 -> 3 chunks
  [1]  81 chars: Hostel fees are paid per semester. A refund is allowed within 15 days of joining.
  [2]  73 chars: The refund excludes the caution deposit. Mess charges are billed monthly.
  [3]  85 chars: Late payment attracts a fine of 50 rupees per day. The fine is capped at 1000 rupees.
overlap 1 -> 5 chunks
  [1]  81 chars: Hostel fees are paid per semester. A refund is allowed within 15 days of joining.
  [2]  87 chars: A refund is allowed within 15 days of joining. The refund excludes the caution deposit.
  [3]  73 chars: The refund excludes the caution deposit. Mess charges are billed monthly.
  [4]  83 chars: Mess charges are billed monthly. Late payment attracts a fine of 50 rupees per day.
  [5]  85 chars: Late payment attracts a fine of 50 rupees per day. The fine is capped at 1000 rupees.
```

With no overlap the sentence "The refund excludes the caution deposit." lands in a different chunk from the refund rule, so a question about refunds can retrieve the 15-day rule and miss the exclusion. With one sentence of overlap the exclusion stays next to its rule, at the price of more chunks.

For fixed-size splitting you can estimate the count without running anything. With length L, chunk size S and overlap O, each new chunk advances S minus O characters, so the count is `ceil((L - O) / (S - O))`. For L = 10,000, S = 800 and O = 100 that is ceil(9,900 / 700) = 15 chunks. With O = 0 it is ceil(10,000 / 800) = 13.

## Common mistakes

- Indexing the raw PDF text without reading it. Always print 20 random chunks and look.
- Splitting tables row by row without repeating the column names.
- Forgetting deletions: a withdrawn document stays retrievable.
- Applying access control after retrieval, in the prompt, by asking the model not to reveal text.
- Tuning chunk size by feel, with no test questions.

## How this is done in industry

Teams usually treat ingestion as a data pipeline with an owner, scheduled runs, logs and a count of documents, chunks and failures per run. Parsers differ by file type, and many teams keep the original text alongside each chunk so a citation can show the exact passage. The index is versioned: a change of chunking or embedding model builds a new index beside the old one, evaluates both on the same questions, then switches. Mixing vectors from two embedding models in one index gives meaningless similarities, so a model change means re-embedding everything.

A common failure pattern: the demonstration works on ten clean documents, then production adds scanned circulars and duplicate versions, and answers become confidently wrong. The model was not the problem; the data was.

## Check yourself

1. Which steps happen offline and which happen on every question?
2. Why should access control be enforced at retrieval time?
3. What goes wrong if you change the embedding model but keep the old vectors?
4. L = 5,000, S = 600, O = 100 characters. How many fixed-size chunks?

### Answers

1. Loading, cleaning, chunking, embedding and storing are offline; retrieval, reranking, prompt building and generation happen per question.
2. Text placed in the prompt is already disclosed to the model and may be repeated; an instruction not to reveal it is not a security boundary.
3. Vectors from different models live in unrelated spaces, so distances between them have no meaning. Re-embed the whole index.
4. ceil((5,000 - 100) / (600 - 100)) = ceil(9.8) = 10 chunks.

## Do this now

Change the example to use a size of 60 and then 200. Run it with overlap 0 and 1. You have succeeded when you can name, for one setting, a question whose answer would be split across two chunks.

## Practise it

Open the LLM Lab in the AI Skills Lab, choose the RAG Lab and try three combinations of chunk size, overlap and top-k. Note the hit score for each and the chunk previews of a missed question. Then start the ingestion part of the LLM Practitioner assignment.

## Further study

- "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", Lewis and others, 2020 (the paper that named RAG).
- The documentation of your parsing library on layout and table extraction.
