import { loadLabEnv } from '../ailab-seed/lab-tools';
import { createGeminiProvider, createLlmGuard } from '../core/llm';

// pnpm ailab:llm:smoke : ONE real call to the configured model, only when GEMINI_API_KEY and GEMINI_MODEL are set (backend/.env).
// Prints the latency and the provider's token counts. The key is never printed, and neither is anything but the first words of the answer.

async function main(): Promise<void> {
  loadLabEnv();
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!key || !model) {
    console.log(
      'skipped: set GEMINI_API_KEY and GEMINI_MODEL in backend/.env to make one real call',
    );
    return;
  }
  const timeoutMs = Number(process.env.AILAB_LLM_TIMEOUT_MS ?? 15000);
  const guard = createLlmGuard({
    provider: createGeminiProvider({ apiKey: key, model }),
    timeoutMs,
    maxInflight: 1,
    maxRetries: 0,
  });
  const started = Date.now();
  try {
    const r = await guard.call({
      system: 'Answer in one short sentence.',
      user: 'Say that the smoke test worked.',
      temperature: 0,
      maxOutputTokens: 40,
    });
    console.log(
      `ok: model ${model}, ${Date.now() - started} ms, ${r.inputTokens} input and ${r.outputTokens} output tokens, answer: "${r.text.replace(/\s+/g, ' ').slice(0, 80)}"`,
    );
  } catch (err) {
    // the guard hides the provider's error on purpose; say only what kind of failure it was
    console.error(
      `failed after ${Date.now() - started} ms: ${(err as { code?: string }).code ?? 'error'} (check the key, the model id and the network)`,
    );
    process.exit(1);
  }
}

void main();
