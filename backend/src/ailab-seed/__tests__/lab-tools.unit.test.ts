import { describe, expect, it } from 'vitest';
import { skipReason } from '../lab-tools';
import { PROMPT_CHALLENGES } from '../prompt-content';
import { REFERENCE_PROMPTS } from '../reference-prompts';

describe('validate-seeds / warm preconditions', () => {
  it('refuses the mock provider and a missing key, accepts a configured model', () => {
    expect(skipReason({})).toMatch(/mock/);
    expect(skipReason({ AILAB_LLM_PROVIDER: 'mock' })).toMatch(/mock/);
    expect(skipReason({ AILAB_LLM_PROVIDER: 'gemini', GEMINI_MODEL: 'm' })).toMatch(
      /GEMINI_API_KEY/,
    );
    expect(
      skipReason({ AILAB_LLM_PROVIDER: 'gemini', GEMINI_MODEL: 'm', GEMINI_API_KEY: 'k' }),
    ).toBeNull();
  });

  it('has a good and a lazy reference prompt for every seeded Prompt Arena challenge', () => {
    for (const c of PROMPT_CHALLENGES) {
      const r = REFERENCE_PROMPTS[c.title];
      expect(r, c.title).toBeDefined();
      expect(r?.good.length).toBeGreaterThan(r?.lazy.length ?? 0);
    }
  });
});
