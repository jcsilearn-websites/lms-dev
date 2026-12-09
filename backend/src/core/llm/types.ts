// The LLM provider interface (step 16, docs/adr/0032-ailab.md). Business code names no vendor: it gets an LlmProvider.

export interface LlmRequest {
  /** instructions of the product; never text of a person */
  system: string;
  /** text of a person or untrusted data: the user turn only */
  user: string;
  temperature: number;
  maxOutputTokens: number;
  /** ask for a JSON answer */
  json?: boolean;
}

export interface LlmResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export interface LlmProvider {
  readonly name: string;
  /** the model id the answers come from (part of the cache key) */
  readonly model: string;
  generate(req: LlmRequest, signal?: AbortSignal): Promise<LlmResult>;
}

/**
 * A failure of the provider. `status` is the HTTP status when there was an answer (undefined = the network failed). Only `retryable`
 * ones are retried and count against the breaker. The message NEVER carries prompt text or the provider's body.
 */
export class LlmProviderError extends Error {
  constructor(
    readonly kind: 'rate_limited' | 'server' | 'network' | 'rejected' | 'blocked' | 'empty',
    readonly status?: number,
  ) {
    super(`llm provider error: ${kind}${status ? ` (${status})` : ''}`);
    this.name = 'LlmProviderError';
  }
  get retryable(): boolean {
    return this.kind === 'rate_limited' || this.kind === 'server' || this.kind === 'network';
  }
}
