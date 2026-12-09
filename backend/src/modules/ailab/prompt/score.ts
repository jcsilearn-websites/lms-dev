import { PROMPT_LIMITS } from '../../../contracts';

/** The estimate every screen shows (and labels as an estimate): ceil(characters / 4). Never a real tokenizer's count. */
export const estimateTokens = (chars: number): number =>
  Math.max(1, Math.ceil(chars / PROMPT_LIMITS.charsPerToken));

/**
 * score = round(100 * passed / total * min(1, target / estimate)), rounded ONCE, half up, in integers:
 *   100 * p / t * m / e  with  m = min(target, estimate)   ->   floor((200 * p * m + t * e) / (2 * t * e)).
 * The SQL of the run's closing statement (prompt.repository `finish`) is this same expression; prompt.score.test.ts compares them.
 */
export function promptScore(
  passed: number,
  total: number,
  target: number,
  estimate: number,
): number {
  const e = Math.max(1, estimate);
  const m = Math.min(target, e);
  return Math.floor((200 * passed * m + total * e) / (2 * total * e));
}
