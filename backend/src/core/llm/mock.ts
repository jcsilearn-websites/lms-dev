import { createHash } from 'node:crypto';
import type { LlmProvider, LlmProviderError, LlmRequest, LlmResult } from './types';

// Deterministic, scriptable provider for tests and CI. Default answer: a stable text derived from the request, with the cited
// chunk numbers the RAG prompt contains, so a test can check the whole path. `script` replaces it call by call.
export type MockStep =
  | LlmResult
  | { fail: LlmProviderError }
  | { delayMs: number; then?: LlmResult }
  | ((req: LlmRequest, call: number) => LlmResult | Promise<LlmResult>);

export interface MockProvider extends LlmProvider {
  readonly calls: LlmRequest[];
  /** steps are consumed in order; when empty the default answer is used */
  script(...steps: MockStep[]): void;
  reset(): void;
}

export function mockAnswer(req: LlmRequest, nth = 0): LlmResult {
  // the Prompt Arena's browser tests need a model that does what a prompt says: a system text containing this marker makes the mock
  // answer with the user text unchanged (a mock is never used in production: the policy refuses it there)
  if (req.system.includes('[mock:echo]'))
    return {
      text: req.user,
      inputTokens: Math.ceil((req.system.length + req.user.length) / 4),
      outputTokens: Math.ceil(req.user.length / 4),
    };
  const h = createHash('sha256')
    .update(`${req.system}\n${req.user}\n${req.temperature}\n${req.temperature > 0 ? nth : 0}`)
    .digest('hex');
  const cites = [...req.user.matchAll(/\[(\d{1,2})\]/g)].map((m) => m[1]);
  const first = cites[0];
  // a RAG prompt numbers its chunks "[1]": answer from the first one; otherwise echo a stable token
  const text = first
    ? `According to the documents, see [${first}]. (mock ${h.slice(0, 8)})`
    : `mock answer ${h.slice(0, 12)}`;
  return {
    text,
    inputTokens: Math.ceil((req.system.length + req.user.length) / 4),
    outputTokens: Math.ceil(text.length / 4),
  };
}

export function createMockProvider(model = 'mock-1'): MockProvider {
  const calls: LlmRequest[] = [];
  let steps: MockStep[] = [];
  let n = 0;
  return {
    name: 'mock',
    model,
    calls,
    script(...s) {
      steps = [...s];
    },
    reset() {
      steps = [];
      calls.length = 0;
      n = 0;
    },
    async generate(req, signal) {
      calls.push(req);
      const call = n++;
      const step = steps.shift();
      if (!step) return mockAnswer(req, call);
      if (typeof step === 'function') return step(req, call);
      if ('fail' in step) throw step.fail;
      if ('delayMs' in step) {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, step.delayMs);
          signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
          });
        });
        return step.then ?? mockAnswer(req);
      }
      return step;
    },
  };
}
