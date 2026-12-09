// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { describe, expect, it } from 'vitest';
import { createGeminiProvider } from '../gemini';
import { AilabLlmUnavailableError, createLlmGuard } from '../guard';
import { createMockProvider } from '../mock';
import { LlmProviderError, type LlmRequest } from '../types';

const req: LlmRequest = {
  system: 'sys SECRET-SYSTEM',
  user: 'user SECRET-PROMPT-TEXT',
  temperature: 0,
  maxOutputTokens: 50,
};
const ok = { text: 'fine', inputTokens: 3, outputTokens: 2 };
const noSleep = async () => {};

const guardOf = (
  provider = createMockProvider(),
  o: Partial<Parameters<typeof createLlmGuard>[0]> = {},
) => ({
  provider,
  guard: createLlmGuard({
    provider,
    timeoutMs: 200,
    maxInflight: 2,
    sleep: noSleep,
    random: () => 0.5,
    ...o,
  }),
});

describe('the LLM guard', () => {
  it('returns the answer with its latency', async () => {
    const { guard } = guardOf();
    const r = await guard.call(req);
    expect(r.text).toMatch(/^mock answer/);
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('times out a call that never answers', async () => {
    const { guard } = guardOf(createMockProvider(), { timeoutMs: 30, maxRetries: 0 });
    const { provider } = guardOf();
    provider.script({ delayMs: 500 });
    const g = createLlmGuard({
      provider,
      timeoutMs: 30,
      maxInflight: 1,
      maxRetries: 0,
      sleep: noSleep,
    });
    await expect(g.call(req)).rejects.toBeInstanceOf(AilabLlmUnavailableError);
    expect(guard).toBeTruthy();
  });

  it('retries a 429 twice and then succeeds', async () => {
    const { provider, guard } = guardOf();
    provider.script(
      { fail: new LlmProviderError('rate_limited', 429) },
      { fail: new LlmProviderError('server', 503) },
      ok,
    );
    const r = await guard.call(req);
    expect(r.text).toBe('fine');
    expect(provider.calls).toHaveLength(3);
  });

  it('gives up after two retries and says only "unavailable"', async () => {
    const { provider, guard } = guardOf();
    provider.script(...[1, 2, 3].map(() => ({ fail: new LlmProviderError('server', 500) })));
    const err = await guard.call(req).catch((e) => e);
    expect(err).toBeInstanceOf(AilabLlmUnavailableError);
    expect(err.code).toBe('ailab_llm_unavailable');
    expect(provider.calls).toHaveLength(3);
    // nothing of the prompt or of the provider in the message
    expect(JSON.stringify([err.message, String(err.stack)])).not.toContain('SECRET');
  });

  it('does not retry a rejected or blocked prompt', async () => {
    const { provider, guard } = guardOf();
    provider.script({ fail: new LlmProviderError('rejected', 400) });
    await expect(guard.call(req)).rejects.toBeInstanceOf(AilabLlmUnavailableError);
    expect(provider.calls).toHaveLength(1);
  });

  it('backs off with jitter between retries', async () => {
    const waits: number[] = [];
    const { provider, guard } = guardOf(createMockProvider(), {
      sleep: async (ms) => {
        waits.push(ms);
      },
      random: () => 1,
      backoffBaseMs: 100,
    });
    provider.script(
      { fail: new LlmProviderError('network') },
      { fail: new LlmProviderError('network') },
      ok,
    );
    await guard.call(req);
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeLessThanOrEqual(101);
    expect(waits[1]).toBeGreaterThan(waits[0] as number); // exponential
  });

  it('opens the breaker after repeated failures, refuses at once, then half-opens and closes on success', async () => {
    let clock = 0;
    const { provider, guard } = guardOf(createMockProvider(), {
      maxRetries: 0,
      failureThreshold: 3,
      cooldownMs: 1000,
      now: () => clock,
    });
    provider.script(...[1, 2, 3].map(() => ({ fail: new LlmProviderError('server', 500) })));
    for (let i = 0; i < 3; i++) await guard.call(req).catch(() => {});
    expect(guard.breakerState()).toBe('open');
    const before = provider.calls.length;
    await expect(guard.call(req)).rejects.toBeInstanceOf(AilabLlmUnavailableError);
    expect(provider.calls.length).toBe(before); // the provider was not called
    clock += 1500;
    const r = await guard.call(req); // the trial call
    expect(r.text).toBeTruthy();
    expect(guard.breakerState()).toBe('closed');
  });

  it('a failing trial call opens the breaker again', async () => {
    let clock = 0;
    const { provider, guard } = guardOf(createMockProvider(), {
      maxRetries: 0,
      failureThreshold: 1,
      cooldownMs: 1000,
      now: () => clock,
    });
    provider.script(
      { fail: new LlmProviderError('server', 500) },
      { fail: new LlmProviderError('server', 500) },
    );
    await guard.call(req).catch(() => {});
    expect(guard.breakerState()).toBe('open');
    clock += 1500;
    await guard.call(req).catch(() => {});
    expect(guard.breakerState()).toBe('open');
  });

  it('a rejected prompt does not count against the breaker', async () => {
    const { provider, guard } = guardOf(createMockProvider(), {
      maxRetries: 0,
      failureThreshold: 2,
    });
    provider.script(...[1, 2, 3, 4].map(() => ({ fail: new LlmProviderError('blocked') })));
    for (let i = 0; i < 4; i++) await guard.call(req).catch(() => {});
    expect(guard.breakerState()).toBe('closed');
  });

  it('limits concurrency, queues a few, then fails fast', async () => {
    const provider = createMockProvider();
    provider.script({ delayMs: 80 }, { delayMs: 80 });
    const guard = createLlmGuard({
      provider,
      timeoutMs: 1000,
      maxInflight: 1,
      queueLimit: 1,
      sleep: noSleep,
    });
    const first = guard.call(req);
    const second = guard.call(req); // waits for the slot
    expect(guard.load()).toEqual({ inflight: 1, queued: 1 });
    // the queue is full: refused at once, the provider is not asked
    await expect(guard.call(req)).rejects.toBeInstanceOf(AilabLlmUnavailableError);
    expect(provider.calls).toHaveLength(1);
    await Promise.all([first, second]);
    expect(provider.calls).toHaveLength(2);
    expect(guard.load()).toEqual({ inflight: 0, queued: 0 });
  });
});

describe('the Gemini driver', () => {
  const answer =
    (body: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(body), { status });

  it('sends the key in a header, never in the URL, and the documented request shape', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const p = createGeminiProvider({
      apiKey: 'not-a-real-key',
      model: 'some-model',
      fetchImpl: (async (url: string, init: RequestInit) => {
        seen = { url, init };
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'hello ' }, { text: 'world' }] } }],
            usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2 },
          }),
        );
      }) as unknown as typeof fetch,
    });
    const r = await p.generate({ ...req, json: true });
    expect(r).toEqual({ text: 'hello world', inputTokens: 7, outputTokens: 2 });
    expect(seen?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/some-model:generateContent',
    );
    expect(seen?.url).not.toContain('not-a-real-key');
    expect(((seen?.init.headers ?? {}) as Record<string, string>)['x-goog-api-key']).toBe(
      'not-a-real-key',
    );
    const body = JSON.parse(String(seen?.init.body));
    expect(body.systemInstruction.parts[0].text).toBe(req.system);
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: req.user }] }]);
    expect(body.generationConfig).toEqual({
      temperature: 0,
      maxOutputTokens: 50,
      responseMimeType: 'application/json',
    });
  });

  it.each([
    [429, 'rate_limited', true],
    [503, 'server', true],
    [400, 'rejected', false],
    [403, 'rejected', false],
  ])(
    'maps HTTP %i to %s (retryable: %s) without echoing the body',
    async (status, kind, retryable) => {
      const p = createGeminiProvider({
        apiKey: 'not-a-real-key',
        model: 'm',
        fetchImpl: answer(
          { error: { message: 'LEAK-BODY not-a-real-key' } },
          status,
        ) as unknown as typeof fetch,
      });
      const err = await p.generate(req).catch((e) => e);
      expect(err).toBeInstanceOf(LlmProviderError);
      expect(err.kind).toBe(kind);
      expect(err.retryable).toBe(retryable);
      expect(JSON.stringify([err.message, err.stack])).not.toMatch(/LEAK-BODY|not-a-real-key/);
    },
  );

  it('treats a blocked prompt, an empty answer and a dead network as the right kinds', async () => {
    const blocked = createGeminiProvider({
      apiKey: 'k-12345678',
      model: 'm',
      fetchImpl: answer({ promptFeedback: { blockReason: 'SAFETY' } }) as unknown as typeof fetch,
    });
    expect((await blocked.generate(req).catch((e) => e)).kind).toBe('blocked');
    const empty = createGeminiProvider({
      apiKey: 'k-12345678',
      model: 'm',
      fetchImpl: answer({
        candidates: [{ content: { parts: [] }, finishReason: 'STOP' }],
      }) as unknown as typeof fetch,
    });
    expect((await empty.generate(req).catch((e) => e)).kind).toBe('empty');
    const down = createGeminiProvider({
      apiKey: 'k-12345678',
      model: 'm',
      fetchImpl: (async () => {
        throw new Error('connect ECONNREFUSED with SECRET');
      }) as unknown as typeof fetch,
    });
    const e = await down.generate(req).catch((x) => x);
    expect(e.kind).toBe('network');
    expect(e.message).not.toContain('SECRET');
  });
});
