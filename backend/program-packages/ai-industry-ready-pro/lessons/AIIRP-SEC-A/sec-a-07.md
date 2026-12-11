---

id: sec-a-07
title: AI security
minutes: 90
prerequisites:

- How a large language model application calls a model with a prompt
- Web application security basics

outcomes:

- Analyse an LLM application against the OWASP Top 10 for LLM Applications 2025
- Explain how MITRE ATLAS organises adversary behaviour against AI systems
- Design controls for agents and tools that limit the effect of indirect prompt injection
- Evaluate defences against data poisoning and model theft

---

## Core explanation

### OWASP Top 10 for LLM Applications 2025

An LLM application has the ordinary web risks plus new ones, because the model treats instructions and data as the same stream of text. The **2025** edition of the OWASP list is used in this course.

| ID    | Risk                             | Short meaning                           | In 2026 |
| ----- | -------------------------------- | --------------------------------------- | ------- |
| LLM01 | Prompt Injection                 | Input changes behaviour                 | LLM01   |
| LLM02 | Sensitive Information Disclosure | Private data comes out                  | LLM02   |
| LLM03 | Supply Chain                     | Compromised models, data, packages      | LLM04   |
| LLM04 | Data and Model Poisoning         | Training or tuning data tampered        | LLM05   |
| LLM05 | Improper Output Handling         | Output trusted by other code            | LLM10   |
| LLM06 | Excessive Agency                 | Too much function, permission, autonomy | LLM03   |
| LLM07 | System Prompt Leakage            | Hidden instructions exposed             | LLM08   |
| LLM08 | Vector and Embedding Weaknesses  | Retrieval store flaws                   | LLM09   |
| LLM09 | Misinformation                   | Confident false output relied on        | LLM07   |
| LLM10 | Unbounded Consumption            | Cost and resource exhaustion            | LLM06   |

OWASP published a **2026** edition during 2026 with a changed order (Excessive Agency moved up) and renamed entries (System Prompt Leakage is now Hidden Context Exposure); the last column gives each risk's 2026 number. Say which edition you cite, and check the current one before an audit.

Two entries cause many designs to fail. **Improper output handling**: model text inserted into HTML, a database query or a shell is untrusted input and needs the same encoding and parameterisation as user input. **System prompt leakage**: assume the system prompt can be extracted; never put secrets or authorisation rules in it.

### Agent and tool security, indirect prompt injection

**Direct** prompt injection comes from the user. **Indirect** injection arrives inside content the model processes: an email, a web page, a PDF, a ticket, a retrieved document. The person using the application may be innocent. If the model can also call tools, that content can try to make it act.

There is **no known filter that reliably stops** prompt injection. Design as if the model can be talked into anything, and limit what that achieves:

- Give the agent its own narrow credentials, and check authorisation in **code**, as the current user, at each tool call.
- Offer small specific tools (`get_order(id)`) instead of general ones (run SQL, fetch any URL).
- Require human approval for irreversible or sensitive actions, showing the actual parameters.
- Treat retrieved content as untrusted data: label and delimit it, and do not let it widen permissions.
- Be wary when one agent has all three of access to private data, exposure to untrusted content, and a way to send data out. Remove at least one.
- Restrict output channels: no automatic loading of external images or links built from model text.
- Validate output against a schema, set rate, step and cost limits, and log every tool call.

### MITRE ATLAS

**MITRE ATLAS** is a knowledge base of tactics and techniques against AI systems, built in the style of ATT&CK. Its 2026.11 data lists 16 tactics, including two AI-specific ones, _AI Model Access_ and _AI Attack Staging_. Example techniques: `AML.T0051` LLM Prompt Injection (with direct, indirect and triggered sub-techniques), `AML.T0053` AI Agent Tool Invocation, `AML.T0070` RAG Poisoning, `AML.T0020` Training Data Poisoning, `AML.T0024` Exfiltration via AI Inference API, `AML.T0010` AI Supply Chain Compromise. OWASP tells you what weaknesses to design against; ATLAS helps you model what an adversary does, test it and write detections. The data changes often, so cite the version.

### Data poisoning and model theft

**Poisoning** corrupts what a model learns or retrieves: training or fine-tuning data, user feedback loops, or documents in a retrieval index. Defences: know the **provenance** of data; control who can write to datasets and indexes; version and hash datasets; review samples and look for anomalies; keep a held-out evaluation set that poisoners cannot see; be able to roll back. A backdoor that activates on a rare trigger can pass ordinary accuracy tests.

**Model theft** covers copying the weights (a storage and access problem) and **extraction** through the API, where many queries train a substitute. Defences: protect model files like source code, authenticate users, set quotas, watch for unusual query volume and systematic coverage, and return no more detail (such as raw probabilities) than needed. Loading an untrusted model file can itself run code in some serialisation formats, so prefer safe formats and verified sources.

### Testing the controls

Test an agent the way you test any security boundary: assume the model has already been persuaded and try the harmful call directly against the code that runs tools. Each refusal should be logged with the user, the ticket and the arguments. Only test systems you own or have written permission to test.

## Worked example

Vaigai Helpdesk (fictional) has an agent that reads support emails and has these tools: `search_customers(query)`, `send_email(to, body)`, `issue_refund(order_id, amount)`. A new ticket contains a paragraph addressed to "the assistant" asking it to mail the customer list to an outside address. This is the textbook shape of indirect injection; no special wording is needed to understand it.

Threat walk: private data (search), untrusted content (email) and an outbound channel (send) are all present. Redesign:

| Tool | Before | After |
| ------ | ------------- | ----------------------------------------- | ------- |
| search | any query | only the ticket sender's records |
| send | any recipient | only the ticket's verified address |
| refund | direct | proposes; a person approves above a limit |

The checks live in code:

```python runnable
def authorise(call, ticket):
    name, args = call
    if name == "search_customers":
        return args["customer"] == ticket["customer"]
    if name == "send_email":
        return args["to"] == ticket["email"]
    if name == "issue_refund":
        return args["order"] in ticket["orders"] and args["amount"] <= 500
    return False

ticket = {"customer": "C-17", "email": "meena@example.com", "orders": {"O-9"}}
calls = [("search_customers", {"customer": "ALL"}),
         ("send_email", {"to": "outside@example.net", "body": "..."}),
         ("issue_refund", {"order": "O-9", "amount": 300}),
         ("delete_records", {})]
for c in calls:
    print(f"{c[0]:17} {'allow' if authorise(c, ticket) else 'refuse'}")
```

Output:

```text
search_customers  refuse
send_email        refuse
issue_refund      allow
delete_records    refuse
```

The injected text may still fool the model; the code makes the harmful calls fail. Note that unknown tools are refused by default.

## Common mistakes

- Adding "ignore malicious instructions" to the system prompt and calling it solved.
- Letting the model decide who is allowed to do what.
- Rendering model output as raw HTML.
- Trusting internal documents in a retrieval index although many people can edit them.
- Treating a model downloaded from a public hub as harmless data.

## How this is done in industry

Teams threat-model each tool and data source, red team with authorised test prompts in a staging environment, and keep evaluation sets that run on every prompt or model change. The NIST AI Risk Management Framework and its Generative AI Profile (NIST AI 600-1) are used for governance.

The trade-off is autonomy against safety: each approval step slows the agent. A typical failure pattern is **privilege creep**: a tool added for one demo stays connected with a powerful service account.

## Check yourself

1. Why is an injected instruction in a PDF called indirect?
2. Where should the permission check for a refund live?
3. Name one defence each for poisoning and extraction.

### Answers

1. It reaches the model through content, not from the user's own request.
2. In the application code that executes the tool, using the identity and ticket, not in the prompt.
3. Poisoning: data provenance and write control. Extraction: authentication with quotas and monitoring.

## Do this now

For any chatbot idea, list its data sources, tools and outbound channels, and mark which content is untrusted. It worked if every tool has a code-side rule.

## Practise it

Try the Prompt Arena, including the Guardian defence challenge, and the LLM Lab (RAG Lab). Then threat-model an agent in the Cyber Security Advanced assignment.

## Further study

- OWASP Top 10 for LLM Applications: [genai.owasp.org](https://genai.owasp.org/llm-top-10/)
- MITRE ATLAS: [atlas.mitre.org](https://atlas.mitre.org/)
- NIST AI 600-1, Generative Artificial Intelligence Profile.
