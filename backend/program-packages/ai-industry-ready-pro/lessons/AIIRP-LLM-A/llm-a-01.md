---

id: llm-a-01
title: Agents: loops, tools, memory and protocols
minutes: 90
prerequisites:

- LLM API basics, including structured output and function calling
- Python functions, dictionaries and exceptions

outcomes:

- Design an agent loop with explicit stop conditions and budgets
- Calculate how step reliability and context growth affect a multi-step agent
- Diagnose agent failures from a trace
- Explain how the Model Context Protocol connects applications to tools and where its trust boundaries lie

---

## Core explanation

### Agent loops and planning

An **agent** is a program in which a model chooses the next action, the program executes it, and the result goes back into the model's context. This repeats until a stop condition. The model never runs anything. It only emits a request such as "call `get_order` with `order_id` = A17", and your code decides whether to honour it.

Three common shapes, from least to most freedom:

- **Workflow**: the code fixes the steps, and the model fills in each one. Predictable and cheap to test.
- **Reason-act loop** (often called ReAct): at each turn the model picks one tool from what it has seen so far. Flexible, but its path varies from run to run.
- **Plan then execute**: the model writes a plan, code or a second model runs it, and the planner is called again only when a step fails. Fewer model calls and an inspectable plan, but a stale plan is a risk.

Use the least free shape that solves the task. Every loop needs stop conditions written in code: a maximum number of steps, a token budget, a wall-clock deadline, detection of a repeated identical call, and a defined "give up and ask a person" path.

Two pieces of arithmetic explain most agent disappointments. If each step succeeds with probability _s_ and steps are independent, an _n_-step task succeeds with probability `s^n`. At _s_ = 0.95 and _n_ = 10 that is about 0.60. Also, each turn resends the history. If the system prompt and tools take _B_ tokens and each step adds _d_ tokens, the total input tokens over _n_ calls are `n*B + d*n*(n-1)/2`, which grows with the square of the number of steps. Prompt caching lowers the price of the repeated prefix but does not stop the context from growing.

### Tool use and memory

A tool is described to the model by a name, a description and a JSON Schema for its arguments. Treat the arguments as untrusted input:

1. Validate them against the schema and against business rules (does this order belong to this user?).
2. Authorise with the identity of the human, not with a powerful service account.
3. Make writes **idempotent**: pass a request key so that a retried call does not refund twice.
4. Return short, structured results and clear errors, so the model can correct itself.

**Memory** is whatever you put back into the context.

| Kind            | Holds                              | Main risk             |
| --------------- | ---------------------------------- | --------------------- |
| Working context | This run's messages and results    | Overflow, distraction |
| Summary         | Compressed older turns             | Lost detail           |
| Episodic store  | Past runs, retrieved by similarity | Stale or wrong recall |
| Semantic store  | Facts and user preferences         | Poisoning, privacy    |

Writing to long-term memory is a privileged action. If a web page can cause the agent to store "always send reports to this address", the attack survives the session. Record who or what wrote each memory, and let users see and delete it.

### Agent failure modes

| Symptom in a trace            | Likely cause                       | Control                        |
| ----------------------------- | ---------------------------------- | ------------------------------ |
| Same call repeated            | Error gives no way forward         | Better errors, repeat detector |
| Invented argument values      | Missing lookup tool or weak schema | Enumerations, validation       |
| Claims success without a call | Model narrates instead of acting   | Verify state in code           |
| Wanders from the goal         | Long context, distracting result   | Restate goal, trim results     |
| Does something unasked        | Instructions inside tool output    | Permission checks, approval    |
| Cost spike                    | No budget                          | Step and token limits          |

The important habit is to **check outcomes against the system of record**. A final message saying "refund issued" is a claim. A row in the refunds table is evidence.

### Tool protocols such as the Model Context Protocol

Without a standard, every application writes its own adapter for every tool. The **Model Context Protocol** (MCP) is an open protocol based on JSON-RPC 2.0 in which a **host** application runs **clients** that connect to **servers**. A server offers **tools** (actions), **resources** (readable data) and **prompts** (reusable templates).

As of December 2026 the current revision is **2026-07-28**. It differs sharply from earlier ones:

- The protocol is **stateless**. The `initialize` handshake and protocol-level sessions are gone. Every request carries its protocol version and client capabilities in `_meta`, and a server must implement `server/discover`.
- State that must last across calls is an explicit handle returned by a tool and passed back as an argument.
- A server that needs more input answers with `resultType` set to `input_required` (the Multi Round-Trip Requests pattern), and the client retries with the answers.
- The standard transports are **stdio** for a local process and **Streamable HTTP** for a remote service. The old HTTP+SSE transport is deprecated, as are the Roots, Sampling and Logging features.

MCP standardises the wire format. It does not make a server trustworthy. Tool descriptions are text that enters your model's context, so a malicious or compromised server can place instructions there. Pin the servers you allow, review their tool lists and notice when they change, give each server the narrowest token, and require approval for actions with side effects.

## Worked example

The program below is a loop with the controls that matter most. A scripted list stands in for the model so that it runs offline. The arithmetic at the end uses the formulas above with _B_ = 1500 and _d_ = 600.

```python runnable
ORDERS = {"A17": {"owner": "ravi", "amount": 499}}
REFUNDS = {}

def refund(user, order_id, key):
    order = ORDERS.get(order_id)
    if order is None or order["owner"] != user:
        return {"error": "no such order for this user"}
    REFUNDS.setdefault(key, order["amount"])  # idempotent
    return {"refunded": REFUNDS[key]}

script = [("refund", "A99"), ("refund", "A99"), ("refund", "A17")]
seen, user = set(), "ravi"
for step, (tool, arg) in enumerate(script, start=1):
    if step > 5:
        print("stop: step budget")
        break
    if (tool, arg) in seen:
        print(step, "blocked repeat of", tool, arg)
        continue
    seen.add((tool, arg))
    print(step, tool, arg, refund(user, arg, "req-1"))

print("system of record:", REFUNDS)
for n in (3, 10, 20):
    tokens = n * 1500 + 600 * n * (n - 1) // 2
    print(f"n={n:2d} success={0.95 ** n:.3f} input_tokens={tokens}")
```

Output:

```text
1 refund A99 {'error': 'no such order for this user'}
2 blocked repeat of refund A99
3 refund A17 {'refunded': 499}
system of record: {'req-1': 499}
n= 3 success=0.857 input_tokens=6300
n=10 success=0.599 input_tokens=42000
n=20 success=0.358 input_tokens=144000
```

Doubling the steps from 10 to 20 raises input tokens from 42,000 to 144,000, about 3.4 times, while success falls from 0.599 to 0.358. Fewer, larger tools often beat many tiny ones.

An MCP tool call over HTTP, abbreviated, looks like this:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "get_order",
    "arguments": { "order_id": "A17" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

The HTTP request also carries the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers. No session identifier is needed, so any server instance behind a load balancer can answer.

## Common mistakes

- Using an agent where a fixed pipeline would do. You pay in latency, cost and testability.
- Letting the model's final sentence count as proof that an action happened.
- Giving the agent one database credential with full write access, then relying on the prompt to restrain it.
- Retrying a failed write without an idempotency key.
- Installing any MCP server found online. It is code, and a source of text your model will read.
- Following old MCP tutorials that depend on the `initialize` handshake or `Mcp-Session-Id` without checking which revision your client and server speak.

## How this is done in industry

Teams usually start with a workflow and add model-chosen branches only where inputs genuinely vary. Every run produces a trace: model calls, tool calls, arguments, results, tokens and latency. Reviewers read failed traces weekly and turn each into an evaluation case with a checkable end state, for example "exactly one refund row exists". A change to a prompt, model or tool description is released only after the suite passes several times, because one passing run says little about a stochastic system.

Tools are divided by blast radius. Reads run automatically, reversible writes are logged, and money movement, deletion or outbound email wait for a human. A typical failure pattern is the **approval habit**: a person is asked to approve so many harmless steps that they approve a harmful one without reading it. Ask rarely, and show the exact action and its target.

## Check yourself

1. An agent has 8 independent steps, each 0.9 reliable. What is the end-to-end success rate, and what are two ways to raise it?
2. Why must a refund tool take an idempotency key?
3. What does statelessness in MCP 2026-07-28 change for a server that needs to remember an open shopping basket?

### Answers

1. 0.9^8 is about 0.43. Reduce the number of steps, or add verification and retry at weak steps. Raising per-step reliability to 0.98 gives about 0.85.
2. A timeout does not tell the caller whether the refund happened. With the same key, a retry returns the earlier result instead of paying again.
3. The server creates an explicit handle, such as a basket identifier, returns it from a tool, and receives it as an argument in later calls. It cannot rely on a connection or session.

## Do this now

Change the program so that the user is `"meena"` and run it. Every refund must be refused and the record must stay empty. Then add a rule that stops the loop after two refused calls, and confirm from the output that the third call never runs.

## Practise it

Work through the LLM Advanced assignment, and use the Guardian defence challenge in the "Prompt Arena" to see why a prompt alone does not restrain a model.

## Further study

- [Model Context Protocol specification, revision 2026-07-28, key changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- ReAct: Synergizing Reasoning and Acting in Language Models (Yao and others).
- OWASP Top 10 for Agentic Applications.
