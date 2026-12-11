import { type Static, type TSchema, Type } from '@sinclair/typebox';

// The Professional Track curriculum (step 17, ADR 0037): the learner's career path (own data only) and the staff curriculum view.

const Id = Type.String({ format: 'uuid' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);

export const CurriculumLabSchema = Type.Object({ label: Type.String(), path: Type.String() });

export const PathStepSchema = Type.Object({
  kind: Type.Union([
    Type.Literal('lesson'),
    Type.Literal('quiz'),
    Type.Literal('exit'),
    Type.Literal('assignment'),
    Type.Literal('final'),
  ]),
  title: Type.String(),
  itemId: Id,
  done: Type.Boolean(),
});
export type PathStep = Static<typeof PathStepSchema>;

export const PathLevelSchema = Type.Object({
  key: Type.String(),
  title: Type.String(),
  /** null when the caller is not enrolled in the course of this level */
  offeringId: Nullable(Id),
  hours: Type.Number(),
  done: Type.Integer(),
  total: Type.Integer(),
  examPercent: Nullable(Type.Number()),
  examPassed: Type.Boolean(),
  modules: Type.Array(Type.Object({ title: Type.String(), steps: Type.Array(PathStepSchema) })),
  assessment: Type.Array(PathStepSchema),
  labs: Type.Array(CurriculumLabSchema),
});
export type PathLevel = Static<typeof PathLevelSchema>;

export const CareerPathSchema = Type.Object({
  installed: Type.Boolean(),
  title: Type.String(),
  next: Nullable(
    Type.Object({
      domain: Type.String(),
      level: Type.String(),
      offeringId: Id,
      step: PathStepSchema,
    }),
  ),
  domains: Type.Array(
    Type.Object({
      key: Type.String(),
      title: Type.String(),
      levels: Type.Array(PathLevelSchema),
    }),
  ),
  capstone: Nullable(Type.Object({ offeringId: Nullable(Id), steps: Type.Array(PathStepSchema) })),
});
export type CareerPath = Static<typeof CareerPathSchema>;

export const CurriculumViewSchema = Type.Object({
  installed: Type.Boolean(),
  title: Type.String(),
  /** counts of fewer members than this are not shown */
  minimum: Type.Integer(),
  outcomesStatus: Type.String(),
  programOutcomes: Type.Array(Type.Object({ id: Type.String(), title: Type.String() })),
  domains: Type.Array(
    Type.Object({
      key: Type.String(),
      title: Type.String(),
      levels: Type.Array(
        Type.Object({
          key: Type.String(),
          title: Type.String(),
          courseCode: Type.String(),
          hours: Type.Number(),
          quizzes: Type.Integer(),
          quizQuestions: Type.Integer(),
          examPaper: Type.Integer(),
          examBank: Type.Integer(),
          outcomes: Type.Array(
            Type.Object({
              id: Type.String(),
              bloom: Type.String(),
              text: Type.String(),
              po: Type.Record(Type.String(), Type.Integer()),
            }),
          ),
          modules: Type.Array(
            Type.Object({
              title: Type.String(),
              hours: Type.Number(),
              lessons: Type.Array(
                Type.Object({ title: Type.String(), topics: Type.Array(Type.String()) }),
              ),
            }),
          ),
          learners: Nullable(Type.Integer()),
          attempted: Nullable(Type.Integer()),
          passPercent: Nullable(Type.Number()),
        }),
      ),
    }),
  ),
});
export type CurriculumView = Static<typeof CurriculumViewSchema>;
