import { type LlmProvider, LlmProviderError } from './types';

// Fail closed (step 16 part 3, step 0a): the deterministic mock provider is for tests and CI. In production, or on Cloud Run, a lab whose
// provider resolves to `mock` (also when AILAB_LLM_PROVIDER is missing) gets THIS provider instead: every call is refused, the guard turns
// that into the plain `ailab_llm_unavailable` answer, the gateway refunds the reserved call, and the `[mock:echo]` marker is never read.

/** true when the configured provider must not serve learners: not a real provider, and the process runs as production */
export function mockIsBlocked(o: {
  provider: string | undefined;
  nodeEnv: string | undefined;
  cloudRunService?: string | undefined;
}): boolean {
  if ((o.provider ?? 'mock') === 'gemini') return false;
  return o.nodeEnv === 'production' || Boolean(o.cloudRunService);
}

export function createUnavailableProvider(): LlmProvider {
  return {
    name: 'unavailable',
    model: 'unavailable',
    async generate() {
      // not retryable and not a health failure: the guard answers at once and the breaker stays closed
      throw new LlmProviderError('rejected');
    },
  };
}
