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

/** The Prompt Arena's refusals in plain words (the server's text is ours, but the budget and outage ones are better said in the lab's voice). */
export function promptMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'run_active')
      return 'One of your runs is still being checked. Wait for it to finish, then run again.';
    if (err.code === 'run_cooldown')
      return `${err.message}. This keeps the shared AI calls fair for everyone.`;
    if (err.code === 'ailab_budget_exceeded')
      return 'You do not have enough AI calls left today for a full run. A run uses one call for each test case; they come back tomorrow.';
    if (err.code === 'prompt_too_long')
      return 'Your prompt is longer than this challenge allows. Shorten it and run again.';
    if (err.code === 'prompt_empty') return 'Write a prompt first.';
    if (err.code === 'challenge_not_ready') return 'This challenge is not ready to run yet.';
    if (err.code === 'challenge_has_runs')
      return 'People have already run this challenge, so its test cases and rules are locked. Make a copy to change them.';
  }
  return ailabMessage(err);
}

/** Why a finished run failed, in words. Calls used by a failed run are given back. */
export function runFailedMessage(code: string | null): string {
  if (code === 'ai_unavailable')
    return 'The AI helper was not available for part of this run, so no score was given. The AI calls it used were given back. Run it again in a minute.';
  return 'This run could not be finished, so no score was given. The AI calls it used were given back. Run it again.';
}

/** The data challenges' and the project check's refusals in plain words. */
export function dataMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'attempts_exhausted')
      return 'You have used all your attempts for this challenge. Ask your instructor if you need more.';
    if (err.code === 'answers_invalid') return err.message;
    if (err.code === 'file_too_large')
      return 'That file is larger than 5 MB. Zip only the project folder, without exported data or images.';
    if (err.code === 'rate_limited' || err.status === 429)
      return 'You can check 5 projects a minute. Wait a moment and try again.';
    if (err.code === 'ailab_disabled')
      return 'AI Skills Lab is not switched on for your college yet. Ask an administrator.';
    if (err.code === 'challenge_exists')
      return 'This challenge is already set up for your college.';
  }
  return ailabMessage(err);
}

/** The Security Lab's refusals in plain words. */
export function securityMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'security_rules_required')
      return 'Read and accept the rules of engagement first. Reload this page to see them.';
    if (err.code === 'rules_version_stale')
      return 'The rules of engagement changed. Reload the page and read them again.';
    if (err.code === 'attempts_exhausted')
      return 'You have used all your attempts for this challenge. Ask your instructor if you need more.';
    if (err.code === 'answers_invalid') return err.message;
    if (err.code === 'security_challenge_exists')
      return 'This challenge is already set up for your college.';
    if (err.code === 'rate_limited' || err.status === 429)
      return 'You are sending answers quickly. Wait a moment and try again.';
  }
  return ailabMessage(err);
}
