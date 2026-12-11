# Viva questions: LLM and PaLM

## Marking guide

Ask 6 to 8 questions in about 10 minutes: at least two from Foundation, two from Practitioner and, for Advanced students, two from Advanced. Ask one follow-up on the student's own assignment. Mark each answer 0 to 3.

| Mark | Meaning                                          |
| ---- | ------------------------------------------------ |
| 0    | No answer or wrong                               |
| 1    | Recalls a term or part of the idea               |
| 2    | Correct and complete in own words                |
| 3    | Correct, with an example, a limit or a trade-off |

The model answer shows what a 2 looks like. Accept other correct wording. Convert the total to the viva marks the institution allots.

## Foundation

1. **What is a token?** A unit the tokeniser produces: a word, part of a word, space or punctuation. The model sees token ids.
2. **How does BPE build its vocabulary?** It starts from small symbols and repeatedly merges the most frequent adjacent pair.
3. **Why is API cost charged per token?** Compute grows with tokens processed and generated; input and output may be priced differently, and system prompt and history are billed on each call.
4. **What is an embedding?** A vector representing text so that related items lie close in the vector space of that model.
5. **What does cosine similarity measure?** The angle between two vectors, ignoring length. It does not measure truth.
6. **What do queries, keys and values do in attention?** The query is compared with keys; softmax of the scaled scores weights the values.
7. **Why divide by the square root of the key dimension?** Large dot products would push softmax to near one-hot values with weak gradients.
8. **What is the context window?** The maximum tokens the model can consider in one request, input and output together in most APIs. It is not long-term memory.
9. **Name the three training stages taught.** Pre-training, instruction tuning, preference tuning (RLHF or DPO).
10. **What is PaLM and what replaced it?** A Google model family; PaLM 2 led on to Gemini and the PaLM API was retired.
11. **Open-weights versus closed model?** Open weights can be downloaded and run under a licence; closed models are reached through an API. Open weights need not be open source.
12. **What does temperature do?** Scales the distribution before sampling; higher gives more variety, not more knowledge.
13. **Why may temperature 0 still vary?** Numerical and batching effects in serving, and provider changes.
14. **What is hallucination?** Fluent output not supported by facts or the given source, because the model predicts likely text.
15. **Which API errors do you retry?** Timeouts, 429 and server errors, with backoff and jitter and a limit; not 400 or 401.

## Practitioner

16. **Describe a RAG pipeline.** Ingest, chunk, embed and index; at query time retrieve, optionally rerank, and generate with citations.
17. **What makes a good chunk?** It carries one coherent idea with its heading, source, version and access metadata.
18. **BM25 versus dense retrieval?** BM25 matches exact terms such as codes; dense retrieval matches meaning. Hybrid uses both.
19. **What is reciprocal rank fusion?** Each document scores the sum of 1/(k + rank) over the lists, so raw scores need not be comparable.
20. **Define MRR.** The mean over queries of one divided by the rank of the first relevant result.
21. **RAG or fine-tuning for changing policy documents?** RAG: it can be updated, cited and access-controlled.
22. **What is LoRA?** Training small low-rank matrices added to frozen weights, which cuts memory and storage. QLoRA also quantises the base model.
23. **What is catastrophic forgetting?** Loss of earlier abilities after tuning; detect it with an evaluation set covering them.
24. **Who executes a tool call?** The application, after validating arguments and permissions.
25. **What is a golden set?** Fixed, reviewed questions with expected behaviour, including unanswerable ones, with a held-back part.
26. **Name two biases of an LLM judge.** Position bias and preference for longer answers.
27. **Prompt caching versus response caching?** The first reuses work on a repeated prefix; the second returns a stored answer, keyed by user scope and version.
28. **HNSW versus IVF?** HNSW searches a layered graph; IVF searches the nearest clusters. Both trade recall for speed.

## Advanced

29. **What is an agent loop and how do you bound it?** The model chooses an action, sees the result and repeats; bound by step, time and cost limits and approvals.
30. **What is distillation, and quantisation?** Training a smaller model on a larger one's outputs; storing weights at lower precision. Both need re-evaluation.
31. **What does the KV cache do?** Stores attention keys and values of earlier tokens to avoid recomputation, at a memory cost per token and sequence.
32. **What is continuous batching?** New requests join the batch as others finish, raising throughput.
33. **Faithfulness versus context recall?** Faithfulness: claims in the answer are supported by retrieved text. Recall: the needed evidence was retrieved.
34. **How do you defend against indirect prompt injection?** Treat retrieved text as data, restrict tools and permissions, validate outputs and require approval for harmful actions.
35. **What is the DPDP position as of December 2026?** Act of 2023 and Rules of November 2025 with phased commencement; most fiduciary duties begin in May 2027.
36. **Why can a benchmark mislead?** Contamination, saturation and narrow tasks that do not match real work.
37. **How would you test a claim of general intelligence?** Ask for the definition, the tasks, unseen test data, independent replication and what would disprove it.
