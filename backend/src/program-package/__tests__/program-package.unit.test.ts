import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Json } from '../../../test/courses-helpers';
import { DefinitionError, validateDefinition } from '../definition';
import { assertInstallTarget, InstallGuardError } from '../guard';

const example = (): Record<string, Json> =>
  JSON.parse(
    readFileSync(path.join(__dirname, '../../../program-packages/irc.example.json'), 'utf8'),
  );

const problems = (d: unknown): string[] => {
  try {
    validateDefinition(d);
  } catch (e) {
    if (e instanceof DefinitionError) return e.problems;
    throw e;
  }
  return [];
};

describe('the example IRC definition', () => {
  it('is valid and has the shape the owner described: four quarters, milestones, the rules, three levels', () => {
    const d = validateDefinition(example());
    expect(d.stages).toHaveLength(4);
    expect(d.stages.every((s) => s.milestone)).toBe(true);
    expect(d.completionRules.minLearningPercent).toBe(85);
    expect(d.completionRules.mandatory?.length).toBeGreaterThan(0);
    expect(d.completionRules.finalPassed).toBe(true);
    expect(d.skills.some((s) => s.minPercent !== undefined)).toBe(true);
    expect(d.final).toBe('q4-milestone');
    expect(d.levelThresholds).toHaveLength(3);
  });
});

describe('definition validation names every problem', () => {
  it('shape: an unknown field, a bad code, a wrong format version', () => {
    expect(problems({ ...example(), surprise: 1 }).length).toBeGreaterThan(0);
    expect(problems({ ...example(), code: 'bad code' }).length).toBeGreaterThan(0);
    expect(problems({ ...example(), formatVersion: 2 }).length).toBeGreaterThan(0);
  });
  it('meaning: unknown references, duplicates, wrong kinds, descending thresholds, no rule', () => {
    const d = example();
    d.completionRules.mandatory = ['nope', 'q3-practical'];
    d.final = 'q1-lesson-1';
    d.levelThresholds = [
      { name: 'A', minPercent: 70 },
      { name: 'B', minPercent: 50 },
    ];
    d.courses[0].modules[0].items.push({ ...d.courses[0].modules[0].items[0] });
    d.stages[1].courses = ['IRC-Q1'];
    d.stages[0].milestone = 'q2-milestone';
    const p = problems(d).join('\n');
    expect(p).toContain('unknown item "nope"');
    expect(p).toContain('"q3-practical" is not an assessment');
    expect(p).toContain('"q1-lesson-1" is not an assessment');
    expect(p).toContain('strictly ascending');
    expect(p).toContain('item key "q1-lesson-1" appears twice');
    expect(p).toContain('is in no stage');
    expect(p).toContain('belongs to a course of another stage');
    const none = example();
    none.completionRules = {};
    none.skills = none.skills.map((s: Json) => ({ ...s, minPercent: undefined }));
    expect(problems(none).join('\n')).toContain('no completion rule at all');
    const tag = example();
    tag.courses[0].modules[1].items[0].skillTags = [{ skill: 'ghost', weight: 1 }];
    expect(problems(tag).join('\n')).toContain('unknown skill "ghost"');
  });
});

describe('the install guard', () => {
  const local = 'postgres://u@localhost:5432/db';
  const remote = 'postgres://u@db.example.com:5432/db';
  const t = (over: Record<string, unknown> = {}) => ({
    slug: 'acme',
    databaseUrls: [local],
    ...over,
  });

  it('allows a local database outside production', () => {
    expect(assertInstallTarget(t(), {})).toEqual({ production: false });
  });
  it('refuses production, Cloud Run and a host that is not on the list, with no flag', () => {
    expect(() => assertInstallTarget(t(), { NODE_ENV: 'production' })).toThrow(InstallGuardError);
    expect(() => assertInstallTarget(t(), { K_SERVICE: 'api' })).toThrow(InstallGuardError);
    expect(() => assertInstallTarget(t({ databaseUrls: [remote] }), {})).toThrow(
      /not on the allowlist/,
    );
  });
  it('an allowlisted host (exact or *.suffix) is allowed; a malformed entry is refused', () => {
    expect(
      assertInstallTarget(t({ databaseUrls: [remote] }), {
        PROGRAM_INSTALL_ALLOWED_HOSTS: 'db.example.com',
      }),
    ).toEqual({ production: false });
    expect(
      assertInstallTarget(t({ databaseUrls: [remote] }), {
        PROGRAM_INSTALL_ALLOWED_HOSTS: '*.example.com',
      }),
    ).toEqual({ production: false });
    expect(() =>
      assertInstallTarget(t({ databaseUrls: [remote] }), {
        PROGRAM_INSTALL_ALLOWED_HOSTS: 'evil.com/x',
      }),
    ).toThrow(InstallGuardError);
    expect(() =>
      assertInstallTarget(t({ databaseUrls: ['postgres://u@evildb.example.com/db'] }), {
        PROGRAM_INSTALL_ALLOWED_HOSTS: '*.example.com.evil',
      }),
    ).toThrow(/not on the allowlist/);
  });
  it('production needs BOTH --allow-production and the college slug typed out', () => {
    const env = { NODE_ENV: 'production' };
    expect(() => assertInstallTarget(t({ allowProduction: true }), env)).toThrow(/typed out/);
    expect(() =>
      assertInstallTarget(t({ allowProduction: true, confirmProduction: 'other' }), env),
    ).toThrow(/typed out/);
    expect(() => assertInstallTarget(t({ confirmProduction: 'acme' }), env)).toThrow(
      /--allow-production/,
    );
    expect(
      assertInstallTarget(t({ allowProduction: true, confirmProduction: 'acme' }), env),
    ).toEqual({ production: true });
    expect(
      assertInstallTarget(
        t({ databaseUrls: [remote], allowProduction: true, confirmProduction: 'acme' }),
        {},
      ),
    ).toEqual({ production: true });
  });
  it('refuses a slug that is not a slug and a missing owner URL', () => {
    expect(() => assertInstallTarget(t({ slug: 'Acme; DROP' }), {})).toThrow(/not a slug/);
    expect(() => assertInstallTarget(t({ databaseUrls: [undefined] }), {})).toThrow(/must be set/);
  });
});
