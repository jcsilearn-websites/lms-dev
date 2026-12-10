import { describe, expect, it } from 'vitest';
import { PROGRESS_RULES } from '../../../contracts';
import { bucketOf, levelOf, meanScore, nextStepOf, percentOf } from '../progress/levels';

const c = (published: number, attempted: number, atLeast60: number, atLeast80: number) => ({
  published,
  attempted,
  atLeast60,
  atLeast80,
});

describe('the lab level', () => {
  it('names the thresholds as constants', () => {
    expect(PROGRESS_RULES.practitionerScore).toBe(60);
    expect(PROGRESS_RULES.provenScore).toBe(80);
    expect(PROGRESS_RULES.summaryMinMembers).toBe(5);
  });
  it('Not started with nothing published or nothing tried', () => {
    expect(levelOf(c(0, 0, 0, 0))).toBe('not_started');
    expect(levelOf(c(3, 0, 0, 0))).toBe('not_started');
  });
  it('Aware after one attempt, however low', () => {
    expect(levelOf(c(3, 1, 0, 0))).toBe('aware');
    expect(levelOf(c(3, 3, 1, 0))).toBe('aware');
  });
  it('Practitioner at two challenges at 60, or all of them when fewer than two exist', () => {
    expect(levelOf(c(3, 2, 2, 0))).toBe('practitioner');
    expect(levelOf(c(1, 1, 1, 0))).toBe('practitioner');
    expect(levelOf(c(1, 1, 0, 0))).toBe('aware');
    expect(levelOf(c(2, 2, 1, 0))).toBe('aware');
  });
  it('Proven only when EVERY published challenge is at 80, one missing is not enough', () => {
    expect(levelOf(c(3, 3, 3, 3))).toBe('proven');
    expect(levelOf(c(3, 3, 3, 2))).toBe('practitioner');
    expect(levelOf(c(3, 2, 2, 2))).toBe('practitioner');
  });
});

describe('the rounding', () => {
  it('rounds a percentage ONCE, half up', () => {
    expect(percentOf(1, 8)).toBe(13); // 12.5
    expect(percentOf(3, 8)).toBe(38); // 37.5
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(0, 5)).toBe(0);
    expect(percentOf(5, 5)).toBe(100);
    expect(percentOf(0, 0)).toBe(0);
  });
  it('the mean of bests rounds once, half up, and counts a challenge not tried as 0', () => {
    expect(meanScore(100 + 59, 2)).toBe(80); // 79.5
    expect(meanScore(90, 3)).toBe(30);
    expect(meanScore(0, 0)).toBe(0);
  });
  it('puts 100 in the last bucket with 90-99', () => {
    expect(bucketOf(0)).toBe(0);
    expect(bucketOf(9)).toBe(0);
    expect(bucketOf(10)).toBe(1);
    expect(bucketOf(99)).toBe(9);
    expect(bucketOf(100)).toBe(9);
  });
});

describe('the next step', () => {
  it('is one plain sentence per state', () => {
    expect(nextStepOf('data', c(1, 0, 0, 0), 'not_started', false)).toMatch(/first attempt/);
    expect(nextStepOf('security', c(3, 0, 0, 0), 'not_started', true)).toBe(
      'Accept the rules to start.',
    );
    expect(nextStepOf('genai', c(3, 1, 0, 0), 'aware', false)).toMatch(/2 more challenges/);
    expect(nextStepOf('genai', c(3, 2, 2, 1), 'practitioner', false)).toMatch(/2 more challenges/);
    expect(nextStepOf('genai', c(3, 3, 3, 3), 'proven', false)).toMatch(/Well done/);
    expect(nextStepOf('llm', c(0, 0, 0, 0), 'not_started', false)).toMatch(/Nothing is published/);
  });
});
