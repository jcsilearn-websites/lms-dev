import { type Static, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

// A PROGRAM DEFINITION (step 15, docs/irc-backend.md): the structure of a training program as a file the owner reviews, installed into ONE named college
// by `pnpm program:install` (src/program-package/install.ts). It holds STRUCTURE only: skills, the courses of each stage with their modules and items,
// the completion rules, the level thresholds. It holds no question, no learner, no mark, no college setting, no file.
// Items are named by a KEY that is stable across installs; the completion rules and the final assessment refer to items by key and the installer turns the
// keys into the new item ids.

const Key = Type.String({ pattern: '^[a-z][a-z0-9_-]{0,39}$' });
const Name = Type.String({ minLength: 1, maxLength: 200, pattern: '^\\S(.*\\S)?$' });
const Percent = Type.Number({ minimum: 0, maximum: 100 });

export const ItemSchema = Type.Object(
  {
    key: Key,
    kind: Type.Union([
      Type.Literal('text'),
      Type.Literal('assessment'),
      Type.Literal('assignment'),
    ]),
    title: Name,
    required: Type.Optional(Type.Boolean()),
    /** assessments only: the passing score the completion rules read */
    passingScore: Type.Optional(Percent),
    /** assessments only: the skills this assessment's score counts for, with a weight 1-100 */
    skillTags: Type.Optional(
      Type.Array(
        Type.Object(
          { skill: Key, weight: Type.Integer({ minimum: 1, maximum: 100 }) },
          { additionalProperties: false },
        ),
        { maxItems: 20 },
      ),
    ),
  },
  { additionalProperties: false },
);
const ModuleSchema = Type.Object(
  { title: Name, items: Type.Array(ItemSchema, { minItems: 1, maxItems: 200 }) },
  { additionalProperties: false },
);
const CourseSchema = Type.Object(
  {
    code: Type.String({ pattern: '^[A-Z0-9][A-Z0-9._-]{0,19}$' }),
    title: Name,
    description: Type.Optional(Type.String({ maxLength: 5000 })),
    modules: Type.Array(ModuleSchema, { minItems: 1, maxItems: 50 }),
  },
  { additionalProperties: false },
);
const Level = Type.Object({ name: Name, minPercent: Percent }, { additionalProperties: false });

export const ProgramDefinitionSchema = Type.Object(
  {
    formatVersion: Type.Literal(1),
    code: Type.String({ pattern: '^[A-Z0-9][A-Z0-9._-]{0,29}$' }),
    /** the version of THIS definition; installing the same version again changes nothing */
    version: Type.Integer({ minimum: 1, maximum: 1000 }),
    title: Name,
    description: Type.Optional(Type.String({ maxLength: 5000 })),
    durationWeeks: Type.Optional(Type.Integer({ minimum: 1, maximum: 520 })),
    requirePlatformApproval: Type.Optional(Type.Boolean()),
    showScoresInVerification: Type.Optional(Type.Boolean()),
    skills: Type.Array(
      Type.Object(
        {
          key: Key,
          name: Name,
          description: Type.Optional(Type.String({ maxLength: 1000 })),
          /** the proficiency levels shown for this skill in this program, ascending; default Beginner / Intermediate / Proficient */
          levels: Type.Optional(Type.Array(Level, { minItems: 1, maxItems: 8 })),
          /** a minimum percentage of this skill to complete the program */
          minPercent: Type.Optional(Percent),
        },
        { additionalProperties: false },
      ),
      { maxItems: 40 },
    ),
    courses: Type.Array(CourseSchema, { minItems: 1, maxItems: 40 }),
    stages: Type.Array(
      Type.Object(
        {
          title: Name,
          /** the course codes that run in this stage (one offering each) */
          courses: Type.Array(Type.String(), { minItems: 1, maxItems: 20 }),
          /** the key of the assessment that closes the stage */
          milestone: Type.Optional(Key),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 20 },
    ),
    completionRules: Type.Object(
      {
        minLearningPercent: Type.Optional(Percent),
        mandatory: Type.Optional(Type.Array(Key, { maxItems: 50 })),
        practical: Type.Optional(Type.Array(Key, { maxItems: 50 })),
        finalPassed: Type.Optional(Type.Boolean()),
        minFinalPercent: Type.Optional(Percent),
      },
      { additionalProperties: false },
    ),
    /** the key of the final assessment */
    final: Type.Optional(Key),
    levelThresholds: Type.Array(Level, { minItems: 1, maxItems: 6 }),
  },
  { additionalProperties: false },
);
export type ProgramDefinition = Static<typeof ProgramDefinitionSchema>;

export class DefinitionError extends Error {
  constructor(readonly problems: string[]) {
    super(`the program definition is not valid:\n  - ${problems.join('\n  - ')}`);
  }
}

/** Shape (TypeBox) and meaning (every key, code and reference exists, thresholds ascend). Throws DefinitionError with EVERY problem found. */
export function validateDefinition(input: unknown): ProgramDefinition {
  const problems: string[] = [];
  if (!Value.Check(ProgramDefinitionSchema, input)) {
    for (const e of Value.Errors(ProgramDefinitionSchema, input))
      problems.push(`${e.path || '/'}: ${e.message}`);
    throw new DefinitionError(problems.slice(0, 30));
  }
  const d = input as ProgramDefinition;
  const dup = (label: string, xs: string[]) => {
    const seen = new Set<string>();
    for (const x of xs) {
      if (seen.has(x)) problems.push(`${label} "${x}" appears twice`);
      seen.add(x);
    }
    return seen;
  };
  const skills = dup(
    'skill',
    d.skills.map((s) => s.key),
  );
  const courses = dup(
    'course',
    d.courses.map((c) => c.code),
  );
  const items = new Map<string, { kind: string; course: string }>();
  for (const c of d.courses)
    for (const m of c.modules)
      for (const i of m.items) {
        if (items.has(i.key)) problems.push(`item key "${i.key}" appears twice`);
        items.set(i.key, { kind: i.kind, course: c.code });
        if (i.kind !== 'assessment' && (i.passingScore !== undefined || i.skillTags))
          problems.push(`item "${i.key}": only an assessment has a passing score or skill tags`);
        for (const t of i.skillTags ?? [])
          if (!skills.has(t.skill))
            problems.push(`item "${i.key}" is tagged with unknown skill "${t.skill}"`);
      }
  const stageCourses: string[] = [];
  for (const s of d.stages) {
    for (const c of s.courses) {
      if (!courses.has(c)) problems.push(`stage "${s.title}" uses unknown course "${c}"`);
      stageCourses.push(c);
    }
    if (s.milestone !== undefined) {
      const it = items.get(s.milestone);
      if (!it) problems.push(`stage "${s.title}": unknown milestone item "${s.milestone}"`);
      else if (it.kind !== 'assessment')
        problems.push(`stage "${s.title}": the milestone "${s.milestone}" is not an assessment`);
      else if (!s.courses.includes(it.course))
        problems.push(
          `stage "${s.title}": the milestone "${s.milestone}" belongs to a course of another stage`,
        );
    }
  }
  dup('course in a stage (one course runs once in a program)', stageCourses);
  for (const c of courses)
    if (!stageCourses.includes(c)) problems.push(`course "${c}" is in no stage`);
  const need = (label: string, keys: string[] | undefined, kind: string) => {
    for (const k of keys ?? []) {
      const it = items.get(k);
      if (!it) problems.push(`${label}: unknown item "${k}"`);
      else if (it.kind !== kind)
        problems.push(
          `${label}: "${k}" is not an ${kind === 'assessment' ? 'assessment' : 'assignment'}`,
        );
      else if (!stageCourses.includes(it.course))
        problems.push(`${label}: "${k}" is in a course that is in no stage`);
    }
  };
  need('completionRules.mandatory', d.completionRules.mandatory, 'assessment');
  need('completionRules.practical', d.completionRules.practical, 'assignment');
  if (d.final !== undefined) need('final', [d.final], 'assessment');
  if (
    (d.completionRules.finalPassed || d.completionRules.minFinalPercent !== undefined) &&
    d.final === undefined
  )
    problems.push('completionRules ask for the final assessment but no "final" is named');
  if (d.final !== undefined && items.get(d.final) && items.get(d.final)?.kind === 'assessment') {
    const finalCourse = items.get(d.final)?.course;
    if (finalCourse && !stageCourses.includes(finalCourse))
      problems.push('the final assessment is in a course that is in no stage');
  }
  const asc = (label: string, ls: { name: string; minPercent: number }[]) => {
    for (let i = 1; i < ls.length; i++) {
      const a = ls[i - 1];
      const b = ls[i];
      if (a && b && !(b.minPercent > a.minPercent))
        problems.push(`${label}: thresholds must be strictly ascending`);
    }
    dup(
      `${label}: level`,
      ls.map((l) => l.name),
    );
  };
  asc('levelThresholds', d.levelThresholds);
  for (const s of d.skills) if (s.levels) asc(`skill "${s.key}" levels`, s.levels);
  const hasRule =
    d.completionRules.minLearningPercent !== undefined ||
    (d.completionRules.mandatory?.length ?? 0) > 0 ||
    (d.completionRules.practical?.length ?? 0) > 0 ||
    d.completionRules.finalPassed === true ||
    d.completionRules.minFinalPercent !== undefined ||
    d.skills.some((s) => s.minPercent !== undefined);
  if (!hasRule)
    problems.push('the program has no completion rule at all (it could never be completed)');
  if (problems.length > 0) throw new DefinitionError(problems);
  return d;
}
