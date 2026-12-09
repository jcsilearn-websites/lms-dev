import { type LlmProvider, LlmProviderError, type LlmRequest, type LlmResult } from './types';

// Gemini REST, plain fetch, no SDK. POST {base}/v1beta/models/{model}:generateContent. The key travels in the `x-goog-api-key` header,
// never in a URL (a URL is logged by proxies) and never in a log line. Request and response shapes: ai.google.dev API reference.
const BASE = 'https://generativelanguage.googleapis.com';

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

export function createGeminiProvider(opts: {
  apiKey: string;
  model: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): LlmProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  const base = (opts.baseUrl ?? BASE).replace(/\/$/, '');
  return {
    name: 'gemini',
    model: opts.model,
    async generate(req: LlmRequest, signal?: AbortSignal): Promise<LlmResult> {
      let res: Response;
      try {
        res = await doFetch(
          `${base}/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: req.system }] },
              contents: [{ role: 'user', parts: [{ text: req.user }] }],
              generationConfig: {
                temperature: req.temperature,
                maxOutputTokens: req.maxOutputTokens,
                ...(req.json ? { responseMimeType: 'application/json' } : {}),
              },
            }),
            ...(signal ? { signal } : {}),
          },
        );
      } catch (err) {
        // an abort (our deadline) is rethrown as is so the guard can tell it from a network failure
        if (signal?.aborted) throw err;
        throw new LlmProviderError('network');
      }
      if (res.status === 429) throw new LlmProviderError('rate_limited', 429);
      if (res.status >= 500) throw new LlmProviderError('server', res.status);
      if (!res.ok) throw new LlmProviderError('rejected', res.status);
      let body: GeminiResponse;
      try {
        body = (await res.json()) as GeminiResponse;
      } catch {
        throw new LlmProviderError('server', res.status);
      }
      if (body.promptFeedback?.blockReason) throw new LlmProviderError('blocked');
      const cand = body.candidates?.[0];
      const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      if (!text.trim())
        throw new LlmProviderError(cand?.finishReason === 'SAFETY' ? 'blocked' : 'empty');
      return {
        text,
        inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
      };
    },
  };
}
