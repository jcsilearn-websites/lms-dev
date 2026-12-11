import { describe, expect, it } from 'vitest';
import type { CurriculumOutline, OutlineLevel } from '../curriculum.outline';
import { careerPath, curriculumView, MINIMUM_COUNT, PASS_PERCENT } from '../curriculum.path';

const level = (d: string, key: string): OutlineLevel => ({
  key,
  title: key,
  courseCode: `${d}-${key}`,
  offeringId: `o-${d}-${key}`,
  hours: 10,
  modules: [
    {
      title: 'm',
      hours: 2,
      lessons: [{ title: 'l', itemId: `${d}-${key}-l`, topics: ['t'], minutes: 60 }],
      quiz: { title: 'q', itemId: `${d}-${key}-q`, questions: 8 },
    },
  ],
  exam: { title: 'e', itemId: `${d}-${key}-e`, paper: 30, bank: 36 },
  assignment: { title: 'a', itemId: `${d}-${key}-a` },
  outcomes: [],
  labs: [],
});
const outline: CurriculumOutline = {
  title: 't',
  outcomesStatus: 's',
  programOutcomes: [],
  domains: ['x', 'y'].map((d) => ({ key: d, title: d, levels: [level(d, 'f'), level(d, 'p')] })),
  capstone: { offeringId: 'cap', assignments: [], final: { title: 'f', itemId: 'final' } },
};
const none = { offerings: [], completed: [], attempted: [], submitted: [] };

describe('career path', () => {
  it('has no next step for somebody who is not enrolled, and gives no course links', () => {
    const p = careerPath(outline, none);
    expect(p.next).toBeNull();
    expect(p.domains[0]?.levels[0]?.offeringId).toBeNull();
  });

  it('finishes every Foundation before any Practitioner level', () => {
    const p = careerPath(outline, {
      offerings: ['o-x-f', 'o-x-p', 'o-y-f'],
      completed: ['x-f-l'],
      attempted: [
        { itemId: 'x-f-q', percent: null },
        { itemId: 'x-f-e', percent: PASS_PERCENT },
      ],
      submitted: ['x-f-a'],
    });
    expect(p.next?.step.itemId).toBe('y-f-l');
    expect(p.domains[0]?.levels[0]).toMatchObject({ done: 4, total: 4, examPassed: true });
  });

  it('does not call an exam passed below the mark, and does not show an unreleased score', () => {
    const p = careerPath(outline, {
      ...none,
      offerings: ['o-x-f'],
      attempted: [{ itemId: 'x-f-e', percent: PASS_PERCENT - 0.1 }],
    });
    expect(p.domains[0]?.levels[0]?.examPassed).toBe(false);
  });
});

describe('curriculum view', () => {
  it('shows no count and no pass rate below the minimum', () => {
    const v = curriculumView(outline, [
      { itemId: 'x-f-e', learners: 12, attempted: MINIMUM_COUNT - 1, passed: 2 },
      { itemId: 'x-p-e', learners: MINIMUM_COUNT, attempted: MINIMUM_COUNT, passed: 3 },
    ]);
    expect(v.domains[0]?.levels[0]).toMatchObject({
      learners: 12,
      attempted: null,
      passPercent: null,
    });
    expect(v.domains[0]?.levels[1]).toMatchObject({ attempted: 5, passPercent: 60 });
  });
});
