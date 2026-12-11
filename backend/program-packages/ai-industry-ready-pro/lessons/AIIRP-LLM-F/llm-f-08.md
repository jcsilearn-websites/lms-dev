---

id: llm-f-08
title: Calling an LLM API properly
minutes: 60
prerequisites:

- HTTP basics (methods, headers, status codes)
- Basic Python

outcomes:

- Configure API key handling so that secrets are not exposed
- Apply retries with exponential backoff and jitter to transient errors
- Explain how streaming works and how it can fail
- Diagnose API errors and decide the correct response to each

---

## Core explanation

### Authentication and API key hygiene

Most LLM APIs are HTTP services. You send a JSON body with the model name and messages, and prove who you are with an **API key** in a header (the Gemini API uses `x-goog-api-key`; others use their own headers). Whoever has the key can spend your money, so treat it like a password.

- Read it from an environment variable or a secret manager. Never write it into code.
- Never commit it. Keep `.env` files in `.gitignore` and run a secret scanner.
- Never put it in a web page or mobile app. Anyone can extract it. Your frontend calls **your** backend, which holds the key and enforces who may call and how often.
- Use separate keys per application and environment, restrict them where the provider allows, and set budget alerts.
- Do not log keys or full request headers.
- If a key leaks, create a new one, deploy it, revoke the old one and check usage. Deleting a commit is not enough: assume it has been copied.

Also think about the **data** you send. Remove personal details that are not needed, and follow your organisation's rules and the applicable law.

### Rate limits and retries with backoff

Providers limit how fast you may call, typically in **requests per minute**, **tokens per minute** and **requests per day**. Exceeding any one of them returns **HTTP 429**. Google's documentation states that Gemini limits apply per project, not per key.

For a **transient** failure (429, 408 timeout, 500, 502, 503, 504, and some providers' 529 for overload), retry with:

- **exponential backoff**: wait about 1 s, then 2, 4, 8, up to a cap;
- **jitter**: randomise the wait so many clients do not retry together;
- a **maximum number of attempts**;
- the `Retry-After` header, if sent: wait at least that long.

Do **not** retry errors that will fail the same way: 400 (bad request), 401 (bad key), 403 (not allowed). Some 429s are not temporary either; an exhausted spending cap stays until access resumes, so always cap retries. Many official SDKs already retry; do not stack your own retries on top without knowing this.

### Streaming

Without streaming, you wait for the whole answer. With **streaming**, the server sends it in pieces as it is generated, usually as **server-sent events (SSE)** over the same HTTP response. The total time is similar, but the **time to first token** is much shorter, so the interface feels faster, and long requests are less likely to time out.

Streaming adds work. You must join the pieces, handle the final event (which often carries usage and the stop reason), and handle failure **midway**: an error can arrive after status 200 has already been sent. A half answer must be shown as incomplete or discarded, not saved as final. Validate structured output (such as JSON) only after the stream ends.

### Error handling

Handle each response in layers:

1. **Transport**: DNS, connection and timeout errors. Always set a timeout.
2. **HTTP status**: retry transient ones, fail fast on client errors, record the provider's request id.
3. **Content**: check why generation stopped (finished, length limit, safety block), whether the answer is empty, and whether it matches the expected format.
4. **User experience**: show a plain message and a way to retry; never show raw provider errors, which may reveal internals.

A repeated request can have a side effect (such as sending an email through a tool). Make such actions **idempotent**, for example with a request key, before you retry them.

## Worked example

A retry helper, tested against a fake server so it needs no network and no real waiting.

```python runnable
import random

RETRYABLE = {408, 429, 500, 502, 503, 504, 529}

def call_with_retry(call, max_attempts=4, base=1.0, cap=8.0, sleep=None, rng=None):
    rng = rng or random.Random()
    for attempt in range(1, max_attempts + 1):
        status, body, retry_after = call()
        if status == 200:
            return body
        if status not in RETRYABLE or attempt == max_attempts:
            raise RuntimeError(f"gave up: HTTP {status} after {attempt} attempt(s)")
        backoff = rng.uniform(0, min(cap, base * 2 ** (attempt - 1)))
        wait = max(backoff, retry_after or 0)
        print(f"attempt {attempt}: HTTP {status}, waiting {wait:.2f} s")
        sleep(wait)

# a fake server: rate limited, then busy, then fine
replies = iter([(429, None, 2), (503, None, None), (200, "hello", None)])
waits = []
print(call_with_retry(lambda: next(replies), sleep=waits.append, rng=random.Random(1)))
print(f"total waiting: {sum(waits):.2f} s")

try:
    call_with_retry(lambda: (401, None, None), sleep=waits.append)
except RuntimeError as error:
    print(error)
```

Output:

```text
attempt 1: HTTP 429, waiting 2.00 s
attempt 2: HTTP 503, waiting 1.69 s
hello
total waiting: 3.69 s
gave up: HTTP 401 after 1 attempt(s)
```

The first wait is 2 s because the server asked for it, even though the random backoff was shorter. The 401 is not retried. In real code, pass `time.sleep` as `sleep`, and keep the key in the environment, for example `os.environ["LLM_API_KEY"]`, with a placeholder such as `FAKE-KEY-000` in examples.

A stream, simplified, looks like this:

```text
data: {"delta": "Your fee "}
data: {"delta": "is due on "}
data: {"delta": "10 July."}
data: {"done": true, "reason": "stop"}
```

If the connection drops after the second line, you hold "Your fee is due on ", which must not be presented as a complete answer. Event names differ between providers, so use their SDK or documentation.

## Common mistakes

- Putting the key in frontend JavaScript or a public repository.
- Retrying every error, including 400 and 401, in a tight loop.
- No timeout, so a stuck request holds a worker.
- Assuming 200 means success when a stream can fail later or the answer was cut off at the length limit.

## How this is done in industry

Teams call the provider through one internal module that adds timeouts, retries, a circuit breaker (stop calling for a while after repeated failures), budgets, logging of token counts and request ids, and a fallback message. A typical failure pattern is a **retry storm**: a provider slows down, every client retries at once, and the extra load keeps it down while the bill rises. Backoff with jitter, attempt limits and a breaker prevent this. Keys are rotated and kept in a secret manager.

## Check yourself

1. Why must the API key never be in a mobile app?
2. Which of 400, 429 and 503 should be retried?
3. Why add jitter?
4. What should the application do if a stream breaks halfway?

### Answers

1. The app can be taken apart and the key extracted, letting others spend your money.
2. 429 and 503, with limits and backoff (not a 429 caused by an exhausted spending cap); 400 will fail again.
3. It stops many clients from retrying at the same instant and overloading the service again.
4. Mark the answer incomplete or discard it, tell the user plainly and allow a retry, without saving it as final.

## Do this now

Change the fake server to return 429 four times and run the code. You know it worked if it makes exactly four attempts, waits three times and then raises "gave up".

## Practise it

The "LLM Lab" calls a model for you and enforces a budget, so you can see usage limits from the user's side. In the LLM and PaLM Foundation assignment, include your retry rules as a table of status code and action.

## Further study

- Google, [Gemini API key documentation](https://aistudio.google.com/docs/api-key)
- Google, [Gemini API rate limits](https://aistudio.google.com/docs/rate-limits)
- Google, [Gemini API troubleshooting](https://aistudio.google.com/docs/troubleshooting)
- Anthropic, [API errors](https://platform.claude.com/docs/en/api/errors)
