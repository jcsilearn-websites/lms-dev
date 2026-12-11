---

id: llm-p-05
title: "Structured outputs and tool calling"
minutes: 75
prerequisites:

- Calling an LLM API
- JSON

outcomes:

- Design a JSON schema for a model response with required and closed fields
- Explain the tool calling loop and who executes each step
- Write validation, repair and retry logic that has a bounded number of attempts
- Analyse the risks of letting a model's tool arguments act on real systems

---

## Core explanation

### JSON schema constrained output

Programs need data, not paragraphs. A **JSON Schema** describes the shape of a JSON value: types, required fields, allowed values (`enum`) and whether extra fields are allowed (`additionalProperties`).

```json
{
  "type": "object",
  "properties": {
    "category": { "type": "string", "enum": ["upi", "card", "netbanking", "other"] },
    "amount_inr": { "type": ["number", "null"] },
    "needs_human": { "type": "boolean" }
  },
  "required": ["category", "amount_inr", "needs_human"],
  "additionalProperties": false
}
```

Several providers offer **structured outputs**, which use constrained decoding so the response matches a supplied schema. Support differs: each provider implements a subset of JSON Schema. For example, Anthropic's documentation (as of December 2026) lists numeric limits such as `minimum`, string length limits and recursive schemas as unsupported, and notes that a refusal or a `max_tokens` cut-off can still produce output that does not match. Read the current documentation of your provider.

A valid shape is not a correct answer. A schema can force `amount_inr` to be a number but cannot know that the number was invented. Allow a way to say "unknown" (`null`, or a value such as `other`), otherwise the model is pushed to guess.

### Function and tool calling

**Tool calling** lets a model ask your program to run something: look up an order, search a document, create a ticket. The loop is:

1. Send the question plus a list of tools, each with a name, description and parameter schema.
2. The model replies with a request: a tool name and JSON arguments.
3. **Your code** decides whether to run it, runs it and records the result.
4. You send the result back to the model.
5. The model answers, or asks for another tool.

The model never runs anything itself. Good tool design uses a few clearly named tools with narrow parameters, descriptions that say when to use them, and error messages the model can act on. A model may request several calls in one turn, so handle a list.

Treat arguments as untrusted input. Check that the caller is allowed to see that order, using the **signed-in user's identity from your server**, not an ID the model supplied. Make state-changing tools require confirmation, and make them idempotent so a retry does not refund twice. Tool results can contain text written by outsiders that tries to give the model instructions (prompt injection), so a result must never unlock a new permission.

### Validation, repair and retries

Validate every response even when a provider promises structure. A robust sequence is:

1. Parse the JSON.
2. Check the schema.
3. Check business rules (amount positive, date not in the future, order exists).
4. If it fails, retry once or twice, sending the specific error back.
5. After the limit, use a safe fallback: a human queue or a clear failure.

Bounded retries matter: an unlimited loop can spend money for ever. Retry network errors with exponential backoff and jitter; do not retry a refusal or a permission error unchanged. Avoid silent "repair" that changes meaning, such as replacing an unknown category with the first one in the list.

## Worked example

A small validator with a repair loop. The "model" here is a stand-in function that returns scripted replies, so the code runs without a network.

```python runnable
import json

CATEGORIES = {"upi", "card", "netbanking", "other"}
replies = iter([
    "Sure! Here is the JSON: {\"category\": \"upi\"}",
    "{\"category\": \"UPI payment\", \"amount_inr\": 450, \"needs_human\": false}",
    "{\"category\": \"upi\", \"amount_inr\": 450, \"needs_human\": false}",
])

def fake_model(prompt):          # stands in for an API call
    return next(replies)

def validate(text):
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return None, f"not valid JSON: {exc.msg}"
    if not isinstance(data, dict):
        return None, "top level must be an object"
    expected = {"category", "amount_inr", "needs_human"}
    if set(data) != expected:
        return None, f"fields must be exactly {sorted(expected)}"
    if data["category"] not in CATEGORIES:
        return None, f"category must be one of {sorted(CATEGORIES)}"
    amount = data["amount_inr"]
    if amount is not None and (type(amount) not in (int, float) or amount <= 0):
        return None, "amount_inr must be a positive number or null"
    if not isinstance(data["needs_human"], bool):
        return None, "needs_human must be true or false"
    return data, None

def extract(message, attempts=3):
    prompt = "Extract fields from: " + message
    for attempt in range(1, attempts + 1):
        data, error = validate(fake_model(prompt))
        if data:
            return attempt, data
        print(f"attempt {attempt} rejected: {error}")
        prompt += f"\nYour last reply was rejected: {error}. Reply with JSON only."
    return attempts, {"category": "other", "amount_inr": None, "needs_human": True}

print(extract("I was charged 450 rupees twice on UPI"))
```

Output:

```text
attempt 1 rejected: not valid JSON: Expecting value
attempt 2 rejected: category must be one of ['card', 'netbanking', 'other', 'upi']
(3, {'category': 'upi', 'amount_inr': 450, 'needs_human': False})
```

The first reply wraps JSON in chat text, the second invents a category, and the third passes. If all three had failed, the fallback marks the item for a human instead of guessing.

A tool call looks like this (illustrative output):

```json
{ "tool": "get_order_status", "arguments": { "order_id": "ORD-1043" } }
```

Your server looks up `ORD-1043` **for the signed-in customer only**. If it belongs to someone else, return "not found", the same as for a missing order.

## Common mistakes

- Trusting a schema to guarantee truth.
- Asking for JSON in the prompt only, then parsing with a fragile regular expression.
- Making every field required with no way to express unknown.
- Giving a tool such as "run any SQL" to a model.
- Retrying without telling the model what was wrong, or without a limit.
- Using the model-supplied user ID for authorisation.

## How this is done in industry

Teams define schemas in code (for example with a typed model class) so the same definition validates the response and documents it. They log the raw reply, the validation error and the number of attempts, and watch the rejection rate: a sudden rise often means a model or prompt change. Dangerous tools sit behind human approval and audit logs.

A common failure pattern is an agent with broad tools, built for a demo, then connected to a production database. One confused or manipulated step can change real records. The fix is least privilege: read-only by default, narrow tools, confirmation for writes.

## Check yourself

1. Who executes a tool call?
2. Why is a valid JSON response still not trustworthy?
3. Why must retries be bounded?
4. A model passes `user_id: 42` to a tool. What should the server do?

### Answers

1. Your application; the model only requests it.
2. The shape is checked but the values may be invented or wrong; business rules and sources must be checked.
3. Repeated failures would otherwise loop, adding cost and delay without end.
4. Ignore it for permission decisions and use the authenticated user's identity.

## Do this now

Add a rule to the validator that rejects an amount above 100,000 and a reply that triggers it. It worked if the rejected attempt prints your new error message.

## Practise it

In the Prompt Arena, attempt a transform challenge that turns invoices into JSON and compare your prompt's pass rate with and without an explicit field list. Then add a schema and retry logic to the LLM Practitioner assignment.

## Further study

- The JSON Schema specification at json-schema.org.
- Your provider's documentation on structured outputs and tool use, including its unsupported schema features.
