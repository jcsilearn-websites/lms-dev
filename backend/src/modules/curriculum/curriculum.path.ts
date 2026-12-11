import type { CareerPath, CurriculumView, PathStep } from '../../contracts';
import type { CurriculumOutline, OutlineLevel, OutlineStepRef } from './curriculum.outline';
import type { MyProgressRows } from './curriculum.repository';

// Pure: the outline plus what one member has done, into the career path; the outline plus exam counts, into the staff view.

export const PASS_PERCENT = 60;
export const MINIMUM_COUNT = 5;

export function careerPath(outline: CurriculumOutline, mine: MyProgressRows): CareerPath {
  const enrolled = new Set(mine.offerings);
  const completed = new Set(mine.completed);
  const submitted = new Set(mine.submitted);
  const scores = new Map(mine.attempted.map((a) => [a.itemId, a.percent]));
  const step = (kind: PathStep['kind'], r: OutlineStepRef): PathStep => ({
    kind,
    title: r.title,
    itemId: r.itemId,
    done:
      kind === 'lesson'
        ? completed.has(r.itemId)
        : kind === 'assignment'
          ? submitted.has(r.itemId)
          : kind === 'quiz'
            ? scores.has(r.itemId)
            : (scores.get(r.itemId) ?? -1) >= PASS_PERCENT,
  });

  let next: CareerPath['next'] = null;
  const domains = outline.domains.map((d) => ({
    key: d.key,
    title: d.title,
    levels: d.levels.map((l: OutlineLevel) => {
      const modules = l.modules.map((m) => ({
        title: m.title,
        steps: [...m.lessons.map((x) => step('lesson', x)), step('quiz', m.quiz)],
      }));
      const assessment = [step('exit', l.exam), step('assignment', l.assignment)];
      const all = [...modules.flatMap((m) => m.steps), ...assessment];
      const offeringId = enrolled.has(l.offeringId) ? l.offeringId : null;
      return {
        key: l.key,
        title: l.title,
        offeringId,
        hours: l.hours,
        done: all.filter((s) => s.done).length,
        total: all.length,
        examPercent: scores.get(l.exam.itemId) ?? null,
        examPassed: (scores.get(l.exam.itemId) ?? -1) >= PASS_PERCENT,
        modules,
        assessment,
        labs: l.labs,
      };
    }),
  }));
  // the next thing: Foundation of every domain before any Practitioner level, and so on
  for (let rank = 0; rank < 3 && !next; rank++)
    for (const d of domains) {
      const l = d.levels[rank];
      if (!l?.offeringId) continue;
      const open = [...l.modules.flatMap((m) => m.steps), ...l.assessment].find((s) => !s.done);
      if (open) {
        next = { domain: d.title, level: l.title, offeringId: l.offeringId, step: open };
        break;
      }
    }

  const capSteps = [
    ...outline.capstone.assignments.map((a) => step('assignment', a)),
    step('final', outline.capstone.final),
  ];
  return {
    installed: true,
    title: outline.title,
    next,
    domains,
    capstone: {
      offeringId: enrolled.has(outline.capstone.offeringId) ? outline.capstone.offeringId : null,
      steps: capSteps,
    },
  };
}

export const emptyPath: CareerPath = {
  installed: false,
  title: '',
  next: null,
  domains: [],
  capstone: null,
};

export function curriculumView(
  outline: CurriculumOutline,
  counts: { itemId: string; learners: number; attempted: number; passed: number }[],
): CurriculumView {
  const byItem = new Map(counts.map((c) => [c.itemId, c]));
  const shown = (n: number) => (n >= MINIMUM_COUNT ? n : null);
  return {
    installed: true,
    title: outline.title,
    minimum: MINIMUM_COUNT,
    outcomesStatus: outline.outcomesStatus,
    programOutcomes: outline.programOutcomes,
    domains: outline.domains.map((d) => ({
      key: d.key,
      title: d.title,
      levels: d.levels.map((l) => {
        const c = byItem.get(l.exam.itemId);
        return {
          key: l.key,
          title: l.title,
          courseCode: l.courseCode,
          hours: l.hours,
          quizzes: l.modules.length,
          quizQuestions: l.modules.reduce((n, m) => n + m.quiz.questions, 0),
          examPaper: l.exam.paper,
          examBank: l.exam.bank,
          outcomes: l.outcomes,
          modules: l.modules.map((m) => ({
            title: m.title,
            hours: m.hours,
            lessons: m.lessons.map((x) => ({ title: x.title, topics: x.topics })),
          })),
          learners: c ? shown(c.learners) : null,
          attempted: c ? shown(c.attempted) : null,
          passPercent:
            c && c.attempted >= MINIMUM_COUNT
              ? Math.round((1000 * c.passed) / c.attempted) / 10
              : null,
        };
      }),
    })),
  };
}
