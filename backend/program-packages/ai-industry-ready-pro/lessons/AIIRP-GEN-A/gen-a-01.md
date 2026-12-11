---

id: gen-a-01
title: Agentic design patterns
minutes: 90
prerequisites:

- Tool calling (function calling) with an LLM API
- Basic Python, including dictionaries and loops

outcomes:

- Compare ReAct, plan-and-execute and reflection by control flow, cost and failure behaviour
- Design a routing or multi-agent topology with explicit stop conditions and budgets
- Calculate how per-step reliability compounds across a multi-step agent run
- Configure human-in-the-loop approval gates based on the reversibility and impact of an action

---

## Core explanation

An **agent** is a program in which the model decides the next step at run time. A **workflow** is a program in which your code decides the path and the model fills in individual steps. The difference matters because every decision you hand to the model is a decision you can no longer unit test with a fixed expected value. Start with a single call, move to a workflow when one call is not enough, and use an agent only when the path really depends on what is discovered along the way.

### ReAct, plan-and-execute and reflection

**ReAct** (Reason and Act) interleaves three things in a loop: the model produces a short reasoning step, chooses an action (a tool call), and receives an observation (the tool result), which is appended to the context before the next step. It adapts well to surprises because each decision sees the latest evidence. Its costs are structural: the context grows with every step, so input tokens over n steps grow roughly with n squared, and one wrong observation can steer all later steps.

**Plan-and-execute** separates two roles. A planner produces an ordered list (or a dependency graph) of subtasks before any tool runs; an executor, often a cheaper model or plain code, runs them. Independent subtasks can run in parallel, and a plan is a reviewable artefact: you can validate it against an allow list before anything happens. The weakness is staleness. If step 2 reveals that the plan was wrong, you need a **replan** trigger, such as a tool error, an empty result or a failed check, and a limit on how often replanning may happen.

**Reflection** adds a critic pass: generate, evaluate against criteria, revise. The Reflexion paper describes agents that write a verbal reflection after a failed trial and keep it in memory for the next attempt. Reflection helps when there is a signal the generator did not have: unit test output, a schema validator, a retrieval check. A model that only re-reads its own answer with no new evidence can confidently keep the same error, or damage a correct answer. Prefer a **verifier** that is code over a critic that is a model.

| Pattern          | Decides next step   | Best when            | Main failure              |
| ---------------- | ------------------- | -------------------- | ------------------------- |
| ReAct            | Model, each step    | Path unknown         | Loops, context growth     |
| Plan-and-execute | Planner, up front   | Subtasks known early | Stale plan                |
| Reflection       | Critic, after draft | Checkable output     | Critic with no new signal |

### Routing, multi-agent and human-in-the-loop

**Routing** classifies a request and sends it to a specialised prompt, tool set or model. The router can be rules, a small classifier, or an LLM with a constrained output (an enum). Always include an "unsure" route that goes to a safe default; a router without one forces every odd request into some specialist. Evaluate the router on its own with a confusion matrix, because a misrouted request cannot be rescued by a good specialist.

**Multi-agent** designs use several model contexts with different instructions and tools. Two common topologies are **orchestrator-workers** (a lead agent delegates and merges) and **pipeline** (each agent hands a structured result to the next). The honest reasons to add agents are context isolation (a worker reads 50 files and returns a short summary), least privilege (only one agent can send email) and parallelism. Poor reasons are job titles such as "CEO agent". The costs are extra tokens, lossy hand-offs, and debugging across several transcripts. Define the hand-off as a schema, not free text.

**Human-in-the-loop** means execution pauses for a person at defined points. Decide the gate by two properties of the action, not by how confident the model sounds: **reversibility** and **impact**. A read is automatic. A reversible, low-impact write can be automatic with logging. An irreversible or high-impact action (payment, deletion, external message, permission change) needs approval of the exact arguments. The approval must bind to those arguments: if the agent changes the amount after approval, the approval is void. Store a hash of the canonical arguments with the approval.

> **Key idea:** The model proposes; your code authorises. Approval, limits and permissions live outside the model's context, where a prompt cannot change them.

Every loop needs **stop conditions**: a maximum number of steps, a token budget, a wall-clock limit, repeated-action detection (same tool with same arguments twice), and an explicit "I cannot do this" exit. Make state durable (a checkpoint after each step) so that a run can pause for approval for hours and resume without repeating side effects. Give every side-effecting tool an **idempotency key** so a retry does not pay twice.

## Worked example

Suppose each step of an agent (choose the tool, fill the arguments, read the result correctly) succeeds with probability 0.95 and steps fail independently. A run of n steps succeeds with probability 0.95 to the power n. Independence is an assumption; real errors are correlated, so treat this as a first estimate. Then add a verifier that detects a failed step with probability 0.8 and allows one retry. The per-step success becomes p + (1 - p) x d x p, where d is the detection rate.

```python runnable
def run_success(p, n):
    return p ** n

def with_retry(p, detect):
    return p + (1 - p) * detect * p

for n in (3, 8, 20):
    plain = run_success(0.95, n)
    checked = run_success(with_retry(0.95, 0.8), n)
    print(f"steps={n:2d}  plain={plain:.3f}  verified={checked:.3f}")
```

```text
steps= 3  plain=0.857  verified=0.964
steps= 8  plain=0.663  verified=0.908
steps=20  plain=0.358  verified=0.785
```

At 20 steps the unverified agent finishes correctly barely more than a third of the time. Verification raises per-step success from 0.95 to 0.988 and the 20-step figure to about 0.79. Shortening the path is the other lever: a plan that needs 8 steps instead of 20 beats a better prompt.

Now the loop itself, with budgets, repeat detection and an approval gate. The "model" is a scripted list so you can run it; in a real system `propose` is an LLM call.

```python runnable
import hashlib, json

SCRIPT = [("get_order", {"id": "A12"}), ("get_order", {"id": "A12"}),
          ("refund", {"id": "A12", "amount": 4200})]
GATED = {"refund"}

def digest(tool, args):
    return hashlib.sha256(json.dumps([tool, args], sort_keys=True).encode()).hexdigest()[:8]

def run(script, approvals, max_steps=6):
    seen = set()
    for step, (tool, args) in enumerate(script, 1):
        if step > max_steps:
            return "stopped: step budget"
        key = digest(tool, args)
        if key in seen:
            print(step, tool, "skipped: repeated call")
            continue
        if tool in GATED and key not in approvals:
            return f"paused for approval: {tool} {args} key={key}"
        seen.add(key)
        print(step, tool, "executed")
    return "done"

print(run(SCRIPT, approvals=set()))
print(run(SCRIPT, approvals={digest("refund", {"id": "A12", "amount": 420})}))
```

```text
1 get_order executed
2 get_order skipped: repeated call
paused for approval: refund {'id': 'A12', 'amount': 4200} key=f7caa0bb
1 get_order executed
2 get_order skipped: repeated call
paused for approval: refund {'id': 'A12', 'amount': 4200} key=f7caa0bb
```

The second run was approved for 420 but the agent proposed 4200, so the key differs and it pauses again. That is argument binding.

## Common mistakes

- Building a multi-agent system before measuring a single-agent baseline on the same test set.
- Letting reflection run with no new evidence and no maximum number of rounds.
- Gating on the model's stated confidence instead of on the action's reversibility and impact.
- Approving a plan in natural language, then executing arguments the person never saw.
- Retrying a side-effecting tool after a timeout without an idempotency key.
- Logging only the final answer, so a bad run cannot be reconstructed step by step.

## How this is done in industry

Teams usually draw the system as a state machine first and decide which transitions the model may choose. Orchestration frameworks and durable workflow engines are used for checkpointing and resume, but many production patterns need only a few dozen lines of code; understand the loop before adopting a framework. Each run is traced with a span per model call and per tool call, with token counts, latency and the outcome of each check. An agent owner reviews a sample of traces weekly and turns bad runs into regression cases.

A typical failure pattern: a support agent retries a failing search tool with slightly different wording until the step budget runs out, because the tool returned an empty list with no explanation. The fix is not a longer prompt. Return a structured error ("no records for this account; ask the customer for the order id"), detect repeats, and hand over to a person with the trace attached.

Trade-off to state in a design review: more autonomy raises coverage of unusual cases and also raises cost, latency variance and the size of the blast radius when something is wrong.

## Check yourself

1. Why does a long ReAct run cost more than the step count alone suggests?
2. When does reflection add value, and when does it not?
3. A pipeline has 10 steps at 0.97 each, independent. What is the run success probability?
4. What must an approval record contain so that it cannot be reused for a different action?

### Answers

1. The history is sent again with each call, so total input tokens grow roughly quadratically with the number of steps.
2. It helps when the critic has a signal the generator lacked, such as test output or a validator; without new evidence it can repeat or introduce errors.
3. 0.97 to the power 10 is about 0.737.
4. The tool name, the canonical arguments (or their hash), who approved, when, and an expiry; execution must compare all of them.

## Do this now

Take the loop above and add a token budget: charge 500 units for the first step, then 500 more than the previous step for each later step, and stop when the total would pass 2,000. You know it works when the script stops with a "token budget" message before the third step is charged.

## Practise it

Use the **Prompt Arena** Guardian challenge to see why instructions inside the context cannot be your only control, then apply the patterns in the Generative AI and Prompt Engineering Advanced assignment.

## Further study

- Yao and others, "ReAct: Synergizing Reasoning and Acting in Language Models" [arXiv](https://arxiv.org/abs/2210.03629)
- Shinn and others, "Reflexion: Language Agents with Verbal Reinforcement Learning" [arXiv](https://arxiv.org/abs/2303.11366)
- Anthropic, "Building effective agents" [article](https://www.anthropic.com/engineering/building-effective-agents)
- OWASP Top 10 for LLM Applications 2025, entry LLM06 Excessive Agency [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
