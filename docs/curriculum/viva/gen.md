# Viva questions: Generative AI and Prompt Engineering

## Marking guide

Ask 6 to 8 questions in about 10 minutes, across the levels the student studied, with one follow-up on the student's own assignment (ask them to explain one prompt or result). Mark each answer 0 to 3.

| Mark | Meaning                                          |
| ---- | ------------------------------------------------ |
| 0    | No answer or wrong                               |
| 1    | Recalls a term or part of the idea               |
| 2    | Correct and complete in own words                |
| 3    | Correct, with an example, a limit or a trade-off |

The model answer shows what a 2 looks like. A student who cannot explain their own submitted work should be recorded as such and the case handled under the institution's integrity rules.

## Foundation

1. **Generative versus discriminative model?** A generative model produces new data from a learned distribution; a discriminative one predicts a label.
2. **How does a text generator produce a reply?** It predicts one token at a time, samples, appends and repeats.
3. **Name the parts of a good prompt.** Role, context, task, format and constraints.
4. **Why separate data from instructions?** So that pasted text is processed rather than obeyed, and the prompt stays clear.
5. **Zero-shot versus few-shot?** No examples versus a few worked examples that show format and boundaries.
6. **How do you iterate on a prompt?** Fix test inputs, change one thing, compare, keep a record.
7. **How does a diffusion model make an image?** It starts from noise and removes it step by step with a learned network.
8. **Why distrust text inside generated images?** The model draws shapes and may misspell or invent.
9. **How do you check a generated factual claim?** Against a primary source you open yourself, not by asking the model again.
10. **What should an AI-use disclosure contain?** Tool, purpose, what was used and what you checked.
11. **Give one source of bias in output.** Skewed training data, reproduced in names, roles or regions.

## Practitioner

12. **What is chain-of-thought prompting and its cost?** Asking for intermediate steps; it helps multi-step tasks but adds tokens and latency.
13. **What is self-consistency?** Sampling several answers and taking the majority of a short normalised result.
14. **What is step-back prompting?** First asking for the general principle, then applying it.
15. **System prompt versus user message?** The system prompt sets behaviour and usually takes precedence; neither is a security boundary.
16. **Why use a schema for output?** The program can parse and validate it; values still need checking.
17. **How do you compare two prompt versions fairly?** Same test set, model and settings; look at newly failing cases as well as the rate.
18. **Why version prompts?** To reproduce results and roll back.
19. **Direct versus indirect injection?** From the user's own message, versus from content the system reads such as an e-mail or web page.
20. **Name three layers of defence.** Delimiting, least privilege for tools and data, output validation; approval for risky actions.
21. **Main risks of AI-written code?** Wrong edge cases, security flaws, invented packages and licence questions.
22. **Why not write tests from the implementation?** They confirm its mistakes; derive them from the requirement.
23. **Why split an extraction pipeline into steps?** Each can be tested, retried and fixed on its own.
24. **What is idempotency in a workflow?** Repeating a step has no extra effect, so a retry does not send twice.
25. **What do you check in image-based extraction?** Numbers, counts and positions against the original or business rules.

## Advanced

26. **ReAct versus plan-and-execute?** ReAct interleaves reasoning and actions; plan-and-execute plans first, then runs, replanning if needed.
27. **When is reflection useful?** When there is new evidence such as a failing test, with a round limit.
28. **When do you add a second agent?** Only when a measured single-agent baseline falls short.
29. **What is context compaction and its risk?** Summarising older turns; identifiers, approvals and numbers can be lost unless pinned.
30. **What does an evaluation harness in CI do?** Runs fixed cases on each change and blocks on critical regressions.
31. **Guardrail versus policy enforcement?** Guardrails screen input and output; enforcement in code decides what is allowed regardless of the model.
32. **Name two pitfalls of synthetic data.** Low diversity and invented facts; also bias amplification and leakage from test examples.
33. **What is attack success rate and why also test benign cases?** Share of attacks that succeed; a system refusing everything scores zero but is useless.
34. **What goes into a red-team report?** Scope, method, reproducible finding, severity, fix and retest.
35. **How do you keep a product usable when the model fails?** Timeouts, retries with jitter, tested fallback, clear message and manual route.
36. **What belongs in a return calculation?** Time saved that is actually used, review and rework time, error cost, running and build cost.
37. **What must you check before deploying an open model?** Licence of that model, memory including cache, quality on your tasks and who patches it.
