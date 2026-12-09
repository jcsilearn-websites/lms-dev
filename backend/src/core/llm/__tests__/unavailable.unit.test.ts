import { describe, expect, it } from 'vitest';
import { AilabLlmUnavailableError, createLlmGuard } from '../guard';
import { createMockProvider } from '../mock';
import { createUnavailableProvider, mockIsBlocked } from '../unavailable';

// Step 16 part 3, step 0a: the mock provider never serves learners in production or on Cloud Run.
describe('mockIsBlocked', () => {
  it('blocks the mock in production, also when the variable is missing', () => {
    expect(mockIsBlocked({ provider: 'mock', nodeEnv: 'production' })).toBe(true);
    expect(mockIsBlocked({ provider: undefined, nodeEnv: 'production' })).toBe(true);
  });
  it('blocks the mock on Cloud Run whatever NODE_ENV says', () => {
    expect(
      mockIsBlocked({ provider: undefined, nodeEnv: 'development', cloudRunService: 'api' }),
    ).toBe(true);
  });
  it('leaves a real provider alone and the mock in development and tests', () => {
    expect(
      mockIsBlocked({ provider: 'gemini', nodeEnv: 'production', cloudRunService: 'api' }),
    ).toBe(false);
    expect(mockIsBlocked({ provider: 'mock', nodeEnv: 'test' })).toBe(false);
    expect(mockIsBlocked({ provider: undefined, nodeEnv: 'development' })).toBe(false);
  });
});

describe('the unavailable provider', () => {
  it('answers ailab_llm_unavailable at once, never echoes, never opens the breaker', async () => {
    const guard = createLlmGuard({
      provider: createUnavailableProvider(),
      timeoutMs: 200,
      maxInflight: 2,
      sleep: async () => {},
      random: () => 0.5,
    });
    const req = { system: '[mock:echo]', user: 'say this', temperature: 0, maxOutputTokens: 20 };
    for (let i = 0; i < 8; i++) {
      const err = await guard.call(req).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(AilabLlmUnavailableError);
      expect((err as AilabLlmUnavailableError).code).toBe('ailab_llm_unavailable');
      expect((err as Error).message).not.toMatch(/say this|mock/);
    }
    expect(guard.breakerState()).toBe('closed');
  });
  it('the mock itself still echoes outside production (the marker works where it is allowed)', async () => {
    const r = await createMockProvider().generate({
      system: '[mock:echo]',
      user: 'hi',
      temperature: 0,
      maxOutputTokens: 5,
    });
    expect(r.text).toBe('hi');
  });
});
