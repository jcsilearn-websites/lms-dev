import { type AilabLevel, PROGRESS_RULES } from '../../../contracts';

// The ONE definition of a lab level (docs/ailab.md). Pure: the SQL only counts, this decides. A LAB level, not a certificate.

export interface Counts {
  published: number;
  attempted: number;
  atLeast60: number;
  atLeast80: number;
}

/** Proven: every published challenge at 80 or more. Practitioner: two challenges at 60 or more (all of them when fewer than two exist). Aware: one attempt. */
export function levelOf(c: Counts): AilabLevel {
  if (c.published < 1 || c.attempted < 1) return 'not_started';
  if (c.atLeast80 >= c.published) return 'proven';
  if (c.atLeast60 >= Math.min(PROGRESS_RULES.practitionerChallenges, c.published))
    return 'practitioner';
  return 'aware';
}

/** a percentage rounded ONCE, half up, in integers: 200 * hits + total over 2 * total (the SQL uses the same expression) */
export function percentOf(hits: number, total: number): number {
  return total <= 0 ? 0 : Math.floor((200 * hits + total) / (2 * total));
}

/** the mean of the best scores, a challenge not tried counting 0, rounded once half up */
export function meanScore(sum: number, published: number): number {
  return published <= 0 ? 0 : Math.floor((2 * sum + published) / (2 * published));
}

export function bucketOf(score: number): number {
  return Math.min(PROGRESS_RULES.histogramBuckets - 1, Math.floor(score / 10));
}

const NAMES = {
  llm: 'the RAG Lab',
  genai: 'the Prompt Arena',
  data: 'the data challenges',
  security: 'the Security Lab',
} as const;

/** one plain sentence for the learner */
export function nextStepOf(
  domain: keyof typeof NAMES,
  c: Counts,
  level: AilabLevel,
  needsRules: boolean,
): string {
  if (c.published < 1) return 'Nothing is published here yet.';
  if (needsRules) return 'Accept the rules to start.';
  if (level === 'not_started') return `Open ${NAMES[domain]} and make your first attempt.`;
  if (level === 'proven') return 'Every challenge is at 80 or more. Well done.';
  if (level === 'aware') {
    const need = Math.min(PROGRESS_RULES.practitionerChallenges, c.published) - c.atLeast60;
    return `Reach 60 or more in ${need} more challenge${need === 1 ? '' : 's'} to become a Practitioner.`;
  }
  const left = c.published - c.atLeast80;
  return `Reach 80 or more in ${left} more challenge${left === 1 ? '' : 's'} to be Proven.`;
}
