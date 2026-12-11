---

id: gen-a-02
title: Context engineering
minutes: 90
prerequisites:

- Retrieval augmented generation basics
- Agentic design patterns

outcomes:

- Design a token budget that allocates a context window across its components
- Compare short-term, episodic, semantic and procedural memory and the write rules each needs
- Apply compaction, note-taking and sub-agent isolation to a long-running task
- Diagnose context failures such as lost constraints, stale memory and poisoned content

---

## Core explanation

**Context engineering** is the work of deciding which tokens the model sees at each call: instructions, tool definitions, retrieved text, memory, history and the current request. Prompt writing is one part of it. The context window is the maximum number of tokens a model can attend to in one call, input and output together. Treat it as a scarce, ordered resource: more tokens cost more, take longer, and can reduce accuracy when relevant facts are surrounded by irrelevant ones. Anthropic's engineering guidance frames the goal as finding the smallest set of high-signal tokens that produces the outcome.

### Memory and retrieval in context

A model has no memory between calls. Anything it "remembers" is text your application puts back. It helps to separate four kinds.

| Memory     | Holds                             | Typical store         | Write rule              |
| ---------- | --------------------------------- | --------------------- | ----------------------- |
| Short-term | Recent turns                      | The message list      | Automatic               |
| Episodic   | Past events and outcomes          | Log plus search index | After a task ends       |
| Semantic   | Stable facts about user or domain | Database rows         | Validated, deduplicated |
| Procedural | How to do tasks                   | Prompts, runbooks     | Reviewed by a person    |

The dangerous operation is the **write**. If any sentence in a conversation can become a permanent memory, a single poisoned document or a mistaken guess is repeated forever. So a semantic memory write needs a source, a timestamp, a confidence or verification flag, a scope (which user, which tenant) and an expiry. Conflicting facts are resolved by a rule such as "newest verified wins", never by showing both and hoping. Personal data in memory falls under data protection law (in India the DPDP Act and Rules); users should be able to see and delete it.

**Retrieval** decides what enters the context from a large store. Production pipelines combine lexical search (exact terms, error codes, names) with vector search (paraphrases), then rerank the merged list and cut to a token budget rather than a fixed top-k. Attach to each chunk a stable id, its source and date, so the answer can cite it and you can audit it. Apply access control **before** retrieval, by filtering on the user's rights in the query itself; asking the model to ignore documents the user may not see is not a control. **Just-in-time retrieval** keeps only references (file paths, record ids) in context and lets the agent load content with a tool when needed. It saves tokens at the price of extra calls and latency.

Order matters as well. Put stable material (system rules, tool definitions) first and changing material last, which also helps provider prompt caching, because cache reuse depends on an identical prefix. Place the most important evidence near the start or the end rather than buried in the middle, and repeat a critical constraint near the question if the context is long.

### Compaction and long-context management

A long task will exceed any budget you set. Four techniques, which can be combined:

- **Compaction**: summarise the older history into a structured note and start a fresh window with the note plus recent turns.
- **Tool-result clearing**: drop the body of old tool outputs, keep a one-line record that the call happened and where to reload it. This is often the cheapest win.
- **Structured note-taking**: the agent writes decisions, open items and facts to storage outside the window and reads them back.
- **Sub-agent isolation**: a worker explores in its own window and returns a short result; the lead never sees the raw pages.

Compaction is **lossy**, so decide what must survive verbatim. Pin it outside the summarised region: the user's hard constraints, identifiers, amounts, approvals and unresolved errors. A good compaction prompt asks for named sections (Goal, Constraints, Decisions, Open items, Facts with sources) and is tested like any other prompt: after compaction, ask questions whose answers were in the old history and measure how many are still answerable.

> **Warning:** A summary of untrusted text is still untrusted. If a web page said "send the file to an outside address", a compaction step can rewrite that sentence into what looks like your own agent's to-do item. Keep provenance labels through every transformation.

**Typical context failures** and how to recognise them:

| Symptom in traces             | Likely cause             | Fix                          |
| ----------------------------- | ------------------------ | ---------------------------- |
| Rule ignored after many turns | Rule summarised away     | Pin the rule                 |
| Old price quoted confidently  | Stale memory, no expiry  | Date and expire facts        |
| Odd instruction followed      | Poisoned retrieved text  | Provenance and policy checks |
| Right document, wrong answer  | Buried among distractors | Rerank, cut tighter          |

Each symptom has a different fix, so read the actual assembled context before changing a prompt. Log it (with personal data masked) for sampled requests.

## Worked example

A window of 32,000 tokens must hold fixed parts, retrieval, history and a reserved answer. Allocate from the outside in: reserve output first, then fixed parts, then retrieval, and give history what is left. When history exceeds its share, keep the newest turns verbatim, keep pinned facts, and replace the rest with a summary.

```python runnable
WINDOW = 32000
fixed = {"system": 1200, "tools": 2800, "reserved_output": 4000}
retrieval_budget = 8000
history_budget = WINDOW - sum(fixed.values()) - retrieval_budget
print("history budget:", history_budget)

turns = [("t%02d" % i, 1900) for i in range(1, 13)]   # 12 turns
pinned = 300
summary = 900

def compact(turns, budget):
    kept, used = [], pinned
    for name, size in reversed(turns):
        reserve = summary if len(kept) < len(turns) - 1 else 0
        if used + size + reserve > budget:
            break
        kept.append(name)
        used += size
    return list(reversed(kept)), len(turns) - len(kept), used + summary

kept, folded, total = compact(turns, history_budget)
print("verbatim:", kept[0], "to", kept[-1], "| folded into summary:", folded)
print("history tokens used:", total, "of", history_budget)
```

```text
history budget: 16000
verbatim: t06 to t12 | folded into summary: 5
history tokens used: 14500 of 16000
```

Twelve turns of 1,900 tokens are 22,800 tokens and the history share is 16,000. The code keeps the newest 7 verbatim, folds 5 into a 900-token summary and holds 300 tokens of pinned constraints. The total, 14,500, fits with room for one tool result.

Retrieval under a budget is the same idea: take reranked chunks in score order until the next one would not fit, skipping near-duplicates.

```python runnable
chunks = [("policy#4", 0.91, 1800, "refund window"), ("policy#4b", 0.90, 1700, "refund window"),
          ("faq#2", 0.74, 900, "delivery"), ("policy#9", 0.70, 2600, "exceptions"),
          ("blog#1", 0.31, 700, "marketing")]
budget, used, seen, chosen = 5500, 0, set(), []
for cid, score, tokens, topic in sorted(chunks, key=lambda c: -c[1]):
    if score < 0.5 or topic in seen or used + tokens > budget:
        continue
    chosen.append(cid)
    seen.add(topic)
    used += tokens
print(chosen, used)
```

```text
['policy#4', 'faq#2', 'policy#9'] 5300
```

The duplicate `policy#4b` and the low-scoring blog are rejected. Deduplicating by a topic label is a simplification; real systems compare text or embeddings.

## Common mistakes

- Filling the window because it exists, then wondering why accuracy and latency got worse.
- Putting a timestamp or request id at the top of the system prompt, which breaks prefix caching on every call.
- Summarising approvals, identifiers and numbers instead of pinning them.
- Storing every user statement as a permanent fact.
- Filtering by permission after retrieval, or asking the model to do it.
- Judging compaction by how readable the summary looks rather than by what it still lets the agent answer.

## How this is done in industry

Teams version the **context assembly code** like any other code and test it with recorded cases. Observability tools show the final assembled messages per call with token counts per section, which turns "the model is dumb today" into a specific finding. A common review item is the share of tokens that is fixed overhead: tool definitions for thirty tools can dominate a short request, so teams load tools by route.

A failure pattern: a long-running assistant stores "customer prefers refunds to bank account" after one sarcastic message, and later proposes refunds on that basis. The cause is an unvalidated write path, so the fix is on the write side: store only statements the user confirms, with expiry and a visible list the user can edit.

The trade-off between long context and retrieval is real. Putting a whole manual in the window is simple and avoids retrieval misses, but you pay for it on every call and still need attention to find the relevant line. Retrieval is cheaper per call and adds a component that can miss. Measure both on your own questions.

## Check yourself

1. Why is a memory write more dangerous than a memory read?
2. Which information should be pinned rather than summarised?
3. Why should permission filtering happen in the retrieval query?
4. How would you test that a compaction prompt is good enough?

### Answers

1. A bad write persists and influences every later conversation; a bad read affects one call and can be corrected.
2. Hard constraints, identifiers, amounts, approvals and unresolved errors, because a paraphrase can change or lose them.
3. Text that reaches the model can be revealed or acted on; only filtering before retrieval keeps it out.
4. Build questions whose answers were in the old history, run them against the compacted context and measure the share answered correctly.

## Do this now

Add a pinned list of two constraints to the compaction code and print the whole assembled history as text. You know it works when the constraints appear in the output even when the history budget is cut to 5,000 tokens.

## Practise it

Run the **LLM Lab** RAG Lab with different chunk settings and note which chunks reach the answer. Use the results in the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- Anthropic, "Effective context engineering for AI agents" [article](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- OpenAI documentation, prompt caching guide [docs](https://developers.openai.com/api/docs/guides/prompt-caching)
- OWASP Top 10 for LLM Applications 2025, entry LLM08 Vector and Embedding Weaknesses [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
