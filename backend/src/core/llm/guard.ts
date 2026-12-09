import { ServiceUnavailableError } from '../errors';
import {
  CircuitOpenError,
  createCircuitBreaker,
  OperationTimeoutError,
  withTimeout,
} from '../resilience';
import { counter, histogram, LATENCY_BUCKETS } from '../telemetry';
import { type LlmProvider, LlmProviderError, type LlmRequest, type LlmResult } from './types';

// ONE guard around every LLM call (ADR 0032): a deadline, at most two retries with backoff and jitter (429, 5xx, network and timeouts
// only), a circuit breaker, and a concurrency limit with a bounded queue (then fail fast). Nothing of the provider's answer, error body
// or of the prompt reaches a message or a log: callers get AilabLlmUnavailableError.

export class AilabLlmUnavailableError extends ServiceUnavailableError {
  constructor(readonly retryAfterSeconds = 5) {
    super(
      'ailab_llm_unavailable',
      'The AI service is not available right now. Please try again in a little while.',
    );
  }
}

export interface LlmGuard {
  call(req: LlmRequest): Promise<LlmResult & { latencyMs: number }>;
  breakerState(): 'closed' | 'open' | 'half_open';
  readonly provider: LlmProvider;
  /** calls running + waiting right now (tests, gauges) */
  load(): { inflight: number; queued: number };
}

export interface GuardOptions {
  provider: LlmProvider;
  timeoutMs: number;
  maxInflight: number;
  /** callers allowed to wait for a slot; more are refused at once. Default: 2 x maxInflight */
  queueLimit?: number;
  maxRetries?: number;
  backoffBaseMs?: number;
  failureThreshold?: number;
  cooldownMs?: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createLlmGuard(opts: GuardOptions): LlmGuard {
  const { provider } = opts;
  const queueLimit = opts.queueLimit ?? opts.maxInflight * 2;
  const retries = opts.maxRetries ?? 2;
  const base = opts.backoffBaseMs ?? 250;
  const rnd = opts.random ?? Math.random;
  const sleep = opts.sleep ?? realSleep;
  const now = opts.now ?? Date.now;
  const breaker = createCircuitBreaker({
    name: 'llm',
    failureThreshold: opts.failureThreshold ?? 5,
    cooldownMs: opts.cooldownMs ?? 30_000,
    now,
    onStateChange: (to) =>
      counter('lms_ailab_llm_breaker_transitions_total', 'LLM breaker state changes').add(1, {
        to,
      }),
  });
  let inflight = 0;
  const waiters: (() => void)[] = [];

  const acquire = async (): Promise<void> => {
    if (inflight < opts.maxInflight) {
      inflight += 1;
      return;
    }
    if (waiters.length >= queueLimit) {
      counter('lms_ailab_llm_calls_total', 'LLM calls by outcome').add(1, {
        outcome: 'queue_full',
      });
      throw new AilabLlmUnavailableError(2);
    }
    await new Promise<void>((resolve) => waiters.push(resolve)); // the slot is handed over, inflight stays counted
  };
  const release = () => {
    const next = waiters.shift();
    if (next) next();
    else inflight -= 1;
  };

  // a failure that says the PROVIDER is unwell; a rejected or blocked prompt is the prompt's problem
  const isHealthFailure = (err: unknown) =>
    err instanceof OperationTimeoutError || (err instanceof LlmProviderError && err.retryable);

  const once = (req: LlmRequest) =>
    withTimeout('llm call', opts.timeoutMs, (signal) => provider.generate(req, signal));

  const attempt = async (req: LlmRequest): Promise<LlmResult> => {
    for (let n = 0; ; n++) {
      try {
        return await breaker.exec(() => once(req), isHealthFailure);
      } catch (err) {
        if (err instanceof CircuitOpenError) throw err;
        if (!isHealthFailure(err) || n >= retries) throw err;
        counter('lms_ailab_llm_retries_total', 'LLM retries').add(1);
        // full jitter on an exponential base
        await sleep(Math.floor(rnd() * base * 2 ** n) + 1);
      }
    }
  };

  return {
    provider,
    breakerState: () => breaker.state(),
    load: () => ({ inflight, queued: waiters.length }),
    async call(req) {
      const started = now();
      await acquire();
      try {
        const result = await attempt(req);
        const latencyMs = now() - started;
        counter('lms_ailab_llm_calls_total', 'LLM calls by outcome').add(1, { outcome: 'ok' });
        histogram('lms_ailab_llm_latency_seconds', 'LLM call latency', LATENCY_BUCKETS).record(
          latencyMs / 1000,
        );
        return { ...result, latencyMs };
      } catch (err) {
        const outcome =
          err instanceof CircuitOpenError
            ? 'circuit_open'
            : err instanceof OperationTimeoutError
              ? 'timeout'
              : 'error';
        counter('lms_ailab_llm_calls_total', 'LLM calls by outcome').add(1, { outcome });
        counter('lms_ailab_llm_errors_total', 'LLM failures').add(1, { outcome });
        if (err instanceof CircuitOpenError)
          throw new AilabLlmUnavailableError(Math.ceil(err.retryAfterMs / 1000));
        // a refused prompt (blocked / rejected) is not an outage but the learner cannot be shown the reason either
        throw new AilabLlmUnavailableError();
      } finally {
        release();
      }
    },
  };
}
