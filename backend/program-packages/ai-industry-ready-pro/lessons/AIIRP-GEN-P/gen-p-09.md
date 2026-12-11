---

id: gen-p-09
title: Workflow automation with generative AI
minutes: 75
prerequisites:

- Extraction, classification and summarisation pipelines
- Prompt injection and defences

outcomes:

- Design a workflow with a trigger, steps, review points and an owner
- Configure retries, timeouts, idempotency and a dead-letter path for failures
- Analyse which actions may run automatically and which need human approval
- Calculate the effect of a review policy on human workload

---

## Core explanation

### Triggers and steps

A **workflow** automates a business task as a chain: something happens, steps run, a result is delivered. You can build one with a visual automation tool, a cloud workflow service or your own code with a job queue. The ideas are the same.

A **trigger** starts a run: a form submission, a new e-mail, a file upload, a schedule, or a **webhook** (an HTTP call another system makes to yours). Verify webhooks, for example with a signature, because anyone who knows the address can call it. Triggers are often delivered more than once, so design for duplicates.

Each **step** should have one job, a declared input and output, and a stored result. Typical kinds:

- Deterministic steps: fetch a record, validate, calculate, send.
- Model steps: classify, extract, draft.
- Human steps: approve, correct, reject.

Let the **code decide the path**. A model may return a category from a fixed list, and code maps it to the next step. An open agent that chooses its own steps is more flexible and much harder to test and secure; use a fixed workflow when the steps are known.

Every workflow needs a named **owner** who receives failures, a way to **pause** it, and a manual fallback.

### Review

Place human review where a mistake is costly, visible to outsiders or hard to undo: sending money, deleting data, external messages, decisions about a person. Low-risk and reversible actions, such as adding an internal tag, can run automatically with sampling afterwards.

A review step must show the input, the proposed action and the evidence, and offer approve, edit and reject. Decide what happens when nobody answers: the safe default is **not to act**, and to escalate. An approval should apply to exactly the content shown; if the draft changes, ask again.

Sample some automatic items for audit. Without sampling you cannot know the error rate of the items nobody looked at.

### Failure handling

Networks fail, providers rate-limit, models return unusable output. Classify the failure first:

| Failure          | Example                         | Response                        |
| ---------------- | ------------------------------- | ------------------------------- |
| Transient        | Timeout, rate limit             | Retry with backoff              |
| Permanent        | Invalid input, rejected request | Do not retry; route to a person |
| Bad model output | Fails schema or rules           | Retry once, then review         |
| Partial success  | Sent, but not recorded          | Make steps idempotent           |
- **Timeout** every external call, so a hung request cannot hold a run forever.
- **Retry** with exponential backoff (waits that grow, such as 1, 2, 4, 8 seconds) plus a small random **jitter**, so many clients do not retry together. Cap the attempts.
- **Idempotency** means repeating a step has the same effect as doing it once. Give each business event a key, and record it in the same transaction as the change, or pass it to a service that deduplicates.
- A **dead-letter** list holds items that exhausted their attempts, with the reason, for someone to inspect.
- A **circuit breaker** stops calling a failing service for a while.

Also bound cost: limit loop iterations, input size and runs per hour. A workflow whose output triggers itself can spend a large budget quickly. Log run ID, step, version, duration and outcome; keep personal data out of logs. Visual tools offer parts of this, for example n8n lets you attach an error workflow that starts with an Error Trigger, but you still decide the policy.

## Worked example

A fictional training institute, Pothigai Skills, receives course enquiries by web form. Design:

```yaml
trigger: form_submitted # signed webhook, key = submission_id
owner: admissions-lead
steps:
  - validate: required fields, size under 5 KB
  - classify: model, one of [fees, schedule, eligibility, other]
  - draft: model, uses only the published FAQ passage for that category
  - check: draft has no amount or date that is absent from the passage
  - review: required if category is fees or other, or check fails
  - send: email, idempotency key = submission_id
on_failure:
  retries: 3
  backoff_seconds: [1, 2, 4]
  then: dead_letter and notify owner
```

Now see why the key matters. The code simulates a trigger delivered twice and a send that times out once.

```python runnable
sent = {}
dead = []
failures_left = {"s-2": 1, "s-3": 9}

def send(key):
    if failures_left.get(key, 0) > 0:
        failures_left[key] -= 1
        raise TimeoutError

def handle(key, attempts=4):
    if key in sent:
        return "skipped duplicate"
    for n in range(attempts):
        try:
            send(key)
            sent[key] = n + 1
            return f"sent on attempt {n + 1}"
        except TimeoutError:
            pass  # real code waits 2**n seconds plus jitter
    dead.append(key)
    return "dead-letter"

for event in ["s-1", "s-1", "s-2", "s-3"]:
    print(event, handle(event))
print("emails", len(sent), "dead", dead)
```

Output:

```text
s-1 sent on attempt 1
s-1 skipped duplicate
s-2 sent on attempt 2
s-3 dead-letter
emails 2 dead ['s-3']
```

The first attempt plus three retries make four attempts. In a real system `sent` is a database table with a unique key, so two workers cannot both pass the check. A timeout also does not tell you whether the e-mail left: if the mail provider accepts the message and the reply is lost, a retry can send a second copy unless the provider supports an idempotency key. Know which case you are in and write it down.

Review workload. Suppose 400 enquiries a day, of which 25 percent are `fees` or `other`, and 8 percent of the remaining ones fail the check. All of these go to review, plus a 5 percent audit sample of the rest.

```python runnable
total = 400
sensitive = total * 25 // 100
rest = total - sensitive
failed = rest * 8 // 100
auto = rest - failed
audit = auto * 5 // 100
review = sensitive + failed + audit
print(sensitive, failed, audit, review, review * 2, "minutes at 2 min each")
```

Output:

```text
100 24 13 137 274 minutes at 2 min each
```

About four and a half hours of review a day. If that is too much, improve the classifier or the drafts and prove it with sampled data, rather than quietly removing review.

## Common mistakes

- Retrying a permanent error until the quota is gone.
- No idempotency, so customers receive duplicate messages.
- Failures that only appear in a log nobody reads.
- Approval that times out into "send".
- Giving the workflow one administrator account for every step.
- Automating a process that nobody can describe or do by hand.

## How this is done in industry

Teams start in **shadow mode**: the workflow runs and records what it would do while people carry on as before. Differences are reviewed, then low-risk categories are switched to automatic one at a time. Configuration and prompts are versioned, secrets are held in a secret store, and a kill switch is tested before it is needed. Dashboards show volume, failure and dead-letter counts, review rate, cost per run and the age of the oldest waiting item.

A general failure pattern is the **silent stop**: a credential expires, the trigger stops firing, no error is raised because nothing runs, and the backlog is noticed by a customer. Monitor for the absence of expected runs, not only for errors.

## Check yourself

1. A webhook arrives twice with the same submission ID. What should happen?
2. Why add jitter to backoff?
3. A reviewer is on leave and an approval is waiting. What is the safe default?
4. Which failure should not be retried?

### Answers

1. The second delivery is recognised by its key and causes no second effect.
2. So that many failed clients do not retry at the same moment and overload the service again.
3. Do not act; escalate to a deputy or owner.
4. A permanent one, such as invalid input; retrying only repeats it.

## Do this now

Choose a repetitive college task, such as acknowledging event registrations. Write it as a trigger, at most six steps, one review rule, retry policy, owner and manual fallback on one page. You are done when you can answer "what happens if step 3 fails twice?" from the page alone.

## Practise it

Use the SOC log analysis exercises in the Security Lab of the AI Skills Lab to get used to reading event logs, which is how failed runs are diagnosed. Then submit the workflow design in your Generative AI and Prompt Engineering Practitioner assignment.

## Further study

- n8n documentation, Error handling: [docs.n8n.io](https://docs.n8n.io/flow-logic/error-handling/)
- OWASP LLM06 Excessive Agency, in the Top 10 for LLM Applications 2025: [genai.owasp.org](https://genai.owasp.org/llm-top-10/)
- Your cloud provider's official documentation on retries and dead-letter queues
