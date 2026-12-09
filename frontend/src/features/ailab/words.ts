import { ApiError } from '../../shared/api/client';
import { describeError } from '../../shared/api/errors';

/** What a person is told when the AI helper cannot answer. Never a raw error, never the provider's words. */
export function ailabMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'ailab_budget_exceeded')
      return "You have used today's AI calls. Evaluating still works; the AI answers come back tomorrow.";
    if (err.code === 'ailab_llm_unavailable')
      return 'The AI helper is not available right now. Nothing was used from your daily calls. Try again in a minute.';
    if (err.code === 'ailab_disabled')
      return 'AI Skills Lab is not switched on for your college yet. Ask an administrator.';
    if (err.code === 'rate_limited')
      return 'You are asking quickly. Wait a few seconds and try again.';
  }
  return describeError(err);
}
