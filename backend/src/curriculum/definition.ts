import type { ProgramDefinition } from '../program-package/definition';
import type { AssignmentSource, BlueprintLevel, Curriculum } from './types';

// The program STRUCTURE of the professional track, made from the blueprint. The owner-side installer creates it (one transaction);
// the loader (install.ts) then fills it through the product's own services.

export const CAPSTONE_MODULE = 'Capstone projects';
export const FINAL_MODULE = 'Final assessment';
export const LEVEL_MODULE = 'Level exit and assignment';
export const INDUSTRY_CAPSTONE = 'industry-capstone';

export const quizTitle = (moduleTitle: string) => `Quiz: ${moduleTitle}`.slice(0, 200);
export const examTitle = (levelTitle: string) => `Level exit exam: ${levelTitle}`.slice(0, 200);
export const FINAL_TITLE = 'Final assessment: AI Industry Ready';
export const examKey = (domain: string, level: string) => `${domain}-${level}-exam`;
export const levelCourseTitle = (domainTitle: string, level: BlueprintLevel) =>
  `${domainTitle}: ${level.title}`.slice(0, 200);

export const assignmentTitle = (a: AssignmentSource | undefined, fallback: string) =>
  (a?.title ?? fallback).trim().slice(0, 200);

export function buildDefinition(c: Curriculum): ProgramDefinition {
  const { blueprint: bp } = c;
  const skillOf = (domain: string) => bp.domains.find((d) => d.key === domain)?.skill as string;
  const courses: ProgramDefinition['courses'] = [];
  const mandatory: string[] = [];
  const practical: string[] = [];

  for (const d of bp.domains)
    for (const level of d.levels) {
      const exam = examKey(d.key, level.key);
      mandatory.push(exam);
      practical.push(level.assignment);
      courses.push({
        code: level.courseCode,
        title: levelCourseTitle(d.title, level),
        description: `${level.title} level of ${d.title}.`,
        modules: [
          ...level.modules.map((m) => ({
            title: m.title,
            items: [
              ...m.lessons.map((l) => ({
                key: l.id,
                kind: 'text' as const,
                title: (c.lessons.get(l.id)?.title || l.title).trim().slice(0, 200),
              })),
              { key: `${m.id}-quiz`, kind: 'assessment' as const, title: quizTitle(m.title) },
            ],
          })),
          {
            title: LEVEL_MODULE,
            items: [
              {
                key: exam,
                kind: 'assessment' as const,
                title: examTitle(level.title),
                passingScore: 60,
                skillTags: [{ skill: skillOf(d.key), weight: 100 }],
              },
              {
                key: level.assignment,
                kind: 'assignment' as const,
                title: assignmentTitle(c.assignments.get(level.assignment), level.title),
              },
            ],
          },
        ],
      });
    }

  practical.push(...bp.capstone.assignments);
  courses.push({
    code: bp.capstone.courseCode,
    title: bp.capstone.title,
    description: 'Domain capstones, the cross-domain industry capstone and the final assessment.',
    modules: [
      {
        title: CAPSTONE_MODULE,
        items: bp.capstone.assignments.map((id) => ({
          key: id,
          kind: 'assignment' as const,
          title: assignmentTitle(c.assignments.get(id), id),
        })),
      },
      {
        title: FINAL_MODULE,
        items: [
          {
            key: 'final',
            kind: 'assessment' as const,
            title: FINAL_TITLE,
            passingScore: 60,
            skillTags: bp.domains.map((d) => ({ skill: d.skill, weight: 25 })),
          },
        ],
      },
    ],
  });

  const stage = (title: string, key: 'f' | 'p' | 'a') => ({
    title,
    courses: bp.domains.flatMap((d) =>
      d.levels.filter((l) => l.key === key).map((l) => l.courseCode),
    ),
  });

  return {
    formatVersion: 1,
    code: bp.programCode,
    version: bp.version,
    title: bp.title,
    description:
      'Four domains (large language models, generative AI, data analytics with Power BI, cyber security), three levels each, a capstone and a final assessment.',
    durationWeeks: 24,
    skills: bp.domains.map((d) => ({ key: d.skill, name: d.title.slice(0, 200) })),
    courses,
    stages: [
      stage('Foundation', 'f'),
      stage('Practitioner', 'p'),
      stage('Advanced', 'a'),
      { title: 'Capstone and final assessment', courses: [bp.capstone.courseCode] },
    ],
    completionRules: {
      minLearningPercent: 70,
      mandatory,
      practical,
      finalPassed: true,
    },
    final: 'final',
    levelThresholds: [
      { name: 'Pass', minPercent: 50 },
      { name: 'Merit', minPercent: 65 },
      { name: 'Distinction', minPercent: 80 },
    ],
  };
}
