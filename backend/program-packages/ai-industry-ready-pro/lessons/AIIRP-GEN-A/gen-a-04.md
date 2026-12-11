---

id: gen-a-04
title: Guardrails and policy enforcement
minutes: 90
prerequisites:

- Tool calling with an LLM
- Evaluation harnesses and CI for prompts

outcomes:

- Design layered input and output guardrails for an LLM application
- Calculate precision and recall of a guardrail and choose a threshold by cost
- Write a policy check that authorises tool calls outside the model
- Analyse a prompt injection path and identify which control actually stops it

---

## Core explanation

A **guardrail** is a check around a model that can block, change, or escalate content. A **policy** is a rule about what is allowed, for example "an agent may refund at most 2,000 rupees without a supervisor". The key distinction: guardrails that read text are probabilistic and can be talked around; **enforcement** in your code is deterministic. Use the first to reduce noise and the second to make guarantees.

**Prompt injection** is the problem that a model cannot reliably separate instructions from data, because both are text in the same context. **Direct** injection is typed by the user. **Indirect** injection arrives inside content the system reads: an email, a web page, a PDF, a tool result. OWASP lists prompt injection as LLM01 in its 2025 Top 10 for LLM applications. Delimiters and warnings help a little and are not a security boundary.

### Input and output guardrails

Arrange checks in layers, cheapest first.

| Layer       | Examples                                      | Cost     |
| ----------- | --------------------------------------------- | -------- |
| Shape       | Length limit, file type, encoding             | Very low |
| Rules       | Secret patterns, card-number check, deny list | Low      |
| Classifier  | Topic, toxicity, injection likelihood         | Medium   |
| Model check | Policy judge, groundedness check              | High     |

**Input** guardrails protect the model and the system: limit size (also protects against unbounded consumption), strip invisible characters, detect personal data that should not be sent to a third-party model, and mask it where possible. **Output** guardrails protect the user and downstream systems. Treat model output as **untrusted input**: encode it before putting it into HTML, never pass it to a shell, never concatenate it into SQL, validate it against a schema, and check that any link or image points to an allowed domain, because a rendered image URL can carry data out. OWASP calls this class improper output handling.

Decide the **action** for each check: block, redact, ask the model to retry (with a limit), or route to a person. Decide the **failure mode** when the guardrail itself is down: **fail closed** (refuse) for money, personal data and safety; fail open may be acceptable for a cosmetic tone check, and that choice should be written down.

A guardrail is a classifier, so it has errors both ways. **Precision** is the share of blocked items that were truly bad; **recall** is the share of bad items that were blocked. Because bad inputs are rare, a small false positive rate can mean most blocks are mistakes. Choose the threshold by the cost of each error, not by accuracy.

Streaming complicates output checks: text already shown cannot be recalled. Either buffer sentences before releasing them, or run the full check before display for high-risk routes.

### Policy enforcement outside the model

The model may **request** an action. A separate **policy enforcement point** in your code decides, using facts the model cannot edit: the authenticated user, their role, the tenant, the record owner, limits and the time. Never take identity or permission from the model's arguments. If the model says `user_id: 17`, ignore it and use the session.

Principles that follow:

- **Least privilege**: give a tool the narrowest scope; a read-only database role for a question answering agent.
- **Allow list** of tools per route, with typed and bounded arguments.
- **Capability separation**: a component that reads untrusted content should not also hold the power to send data out. If one agent has private data, untrusted input and an outbound channel, assume that injected text can eventually make it leak.
- **Approval** for irreversible actions, bound to exact arguments.
- **Rate and budget limits** per user and per tenant.
- **Audit** every decision with the rule that fired.

> **Key idea:** Ask "if the model were fully controlled by an attacker, what could it do?" Whatever it can do then is your real security posture.

Policies can be plain code or a policy engine with its own rule language. The important part is that they are versioned, tested and independent of the prompt.

## Worked example

First the enforcement point. The model produced a tool call; code decides.

```python runnable
LIMITS = {"support": 2000, "supervisor": 20000}

def authorise(session, tool, args, orders):
    if tool not in session["tools"]:
        return "deny: tool not allowed"
    order = orders.get(args.get("order_id"))
    if order is None or order["tenant"] != session["tenant"]:
        return "deny: unknown order"
    amount = args.get("amount")
    if type(amount) is not int or amount <= 0 or amount > order["paid"]:
        return "deny: bad amount"
    if amount > LIMITS[session["role"]]:
        return "needs approval"
    return "allow"

orders = {"O1": {"tenant": "acme", "paid": 5000}, "O2": {"tenant": "zen", "paid": 900}}
session = {"tenant": "acme", "role": "support", "tools": {"refund"}}
for call in [("refund", {"order_id": "O1", "amount": 500}),
             ("refund", {"order_id": "O1", "amount": 4000}),
             ("refund", {"order_id": "O2", "amount": 100}),
             ("export_all", {})]:
    print(call[0], call[1], "->", authorise(session, call[0], call[1], orders))
```

```text
refund {'order_id': 'O1', 'amount': 500} -> allow
refund {'order_id': 'O1', 'amount': 4000} -> needs approval
refund {'order_id': 'O2', 'amount': 100} -> deny: unknown order
export_all {} -> deny: tool not allowed
```

The third request names another tenant's order and is denied with "unknown order", the same answer as a missing one, so nothing is revealed. No wording in a prompt can change these results.

Second, choosing a classifier threshold. Suppose 1,000 inputs contain 20 attacks. At a loose threshold the filter blocks 18 attacks and 45 normal inputs; at a strict threshold it blocks 12 attacks and 5 normal inputs. Suppose a missed attack costs 200 units and a wrongly blocked user costs 4 units.

```python runnable
def report(name, tp, fp, attacks=20, miss_cost=200, block_cost=4):
    fn = attacks - tp
    precision, recall = tp / (tp + fp), tp / attacks
    cost = fn * miss_cost + fp * block_cost
    print(f"{name:6s} precision={precision:.3f} recall={recall:.2f} cost={cost}")

report("loose", 18, 45)
report("strict", 12, 5)
```

```text
loose  precision=0.286 recall=0.90 cost=580
strict precision=0.706 recall=0.60 cost=1620
```

The loose threshold has low precision (most blocks are false alarms) but a much lower expected cost under these assumptions. If a blocked user cost 100 units instead of 4, the ranking would reverse. State the assumptions with the choice.

Third, an indirect injection path. A mail assistant reads an incoming message containing hidden text asking it to forward the mailbox. A text filter might catch this wording, and might not catch a paraphrase. The control that works is that the summarising component has **no send tool**, and any outbound message needs approval that shows the recipient and the body.

## Common mistakes

- Writing "never reveal secrets" in the system prompt and putting the secret there anyway. Assume the system prompt can leak.
- Using the same model to decide whether its own output is safe and treating that as a guarantee.
- Taking the user id, price or role from the tool arguments.
- Failing open silently when the moderation service times out.
- Checking only the user's message and not retrieved documents or tool results.
- Measuring only how many attacks were blocked, never how many honest users were.

## How this is done in industry

Teams combine provider moderation services, open-source classifiers, pattern rules and their own policy code. Security reviews draw the **data flow** and mark every place untrusted text enters and every place an action leaves. Each guardrail has an owner, a metric (precision and recall on a labelled set), a latency budget and an alert on a sudden change in block rate, which often signals an attack or a broken release.

A typical failure pattern: a guardrail is added after an incident, tuned on the examples from that incident, and then blocks ordinary requests that share a word with them. Users learn to rephrase until it passes, so it annoys honest people and does not stop a determined one. The cure is a balanced evaluation set with benign look-alikes.

Latency is a real constraint. Run cheap checks inline and in parallel with the model call where possible, and reserve model-based judges for the routes where the cost of a mistake justifies them.

## Check yourself

1. Why is a system prompt not an access control?
2. A filter blocks 30 inputs, of which 24 are truly bad, out of 40 bad inputs total. Give precision and recall.
3. Which design property stops data leaving even when injection succeeds?
4. When should a guardrail fail closed?

### Answers

1. The model can be persuaded to ignore it and its text can leak; authorisation must be enforced by code outside the model.
2. Precision 24/30 = 0.80; recall 24/40 = 0.60.
3. Capability separation: the component that reads untrusted content has no outbound channel, or outbound actions need approval.
4. When the protected action involves money, personal data, safety or anything irreversible.

## Do this now

Add a daily refund total per session to `authorise` and require approval when it passes 5,000. You know it works when a third 2,000 refund in the same session returns "needs approval". Test only in your own sandbox.

## Practise it

Play the **Prompt Arena** Guardian defence challenge and note which defences are textual and which would be enforceable in code. Carry this into the Generative AI and Prompt Engineering Advanced assignment. Security testing of any real system needs written authorisation.

## Further study

- OWASP Top 10 for LLM Applications 2025 [OWASP GenAI](https://genai.owasp.org/llm-top-10/)
- NIST AI 600-1, Generative AI Profile [PDF](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf)
