import { type Static, type TSchema, Type } from '@sinclair/typebox';

// AI Skills Lab part 3 (step 16, docs/ailab.md, ADR 0034): per-member seeded data challenges (Power BI practice) and the project inspector.
// No response here ever carries an expected value: a learner gets correct / incorrect per question and a score.

import { NOT_BLANK } from './ailab';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const closed = { additionalProperties: false } as const;

export const DATA_LIMITS = {
  answerChars: 200,
  answers: 12,
  attemptsCap: { default: 5, min: 1, max: 50 },
  attemptsListed: 50,
  boardRows: 20,
  titleChars: 200,
  briefChars: 4000,
  projectUploadBytes: 5 * 1024 * 1024,
  projectEntries: 2000,
  projectUncompressedBytes: 20 * 1024 * 1024,
  projectChecksPerMinute: 5,
  projectChecksListed: 20,
} as const;

export const DataChallengeParamsSchema = Type.Object({ challengeId: Id }, closed);
export const DataFileParamsSchema = Type.Object(
  { challengeId: Id, name: Type.String({ pattern: '^[a-z0-9_.-]{1,60}$', maxLength: 60 }) },
  closed,
);
export const DataMemberParamsSchema = Type.Object({ challengeId: Id, memberId: Id }, closed);

const Status = Type.Union([
  Type.Literal('draft'),
  Type.Literal('published'),
  Type.Literal('archived'),
]);

export const DataChallengeSummarySchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    title: Type.String(),
    attemptsCap: Type.Integer(),
    attemptsLeft: Type.Integer(),
    bestScore: Nullable(Type.Integer()),
  },
  closed,
);
export const DataChallengeListSchema = Type.Object(
  { items: Type.Array(DataChallengeSummarySchema) },
  closed,
);

export const DataQuestionSchema = Type.Object(
  {
    id: Type.String(),
    kind: Type.Union([Type.Literal('number'), Type.Literal('text')]),
    text: Type.String(),
  },
  closed,
);
export const DataHintSchema = Type.Object(
  { questionId: Type.String(), text: Type.String() },
  closed,
);
export const DataChallengeDetailSchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    title: Type.String(),
    brief: Type.String(),
    attemptsCap: Type.Integer(),
    attemptsLeft: Type.Integer(),
    bestScore: Nullable(Type.Integer()),
    files: Type.Array(Type.Object({ name: Type.String() }, closed)),
    questions: Type.Array(DataQuestionSchema),
    /** the reference DAX hints: present only once the member has had a perfect attempt */
    hints: Nullable(Type.Array(DataHintSchema)),
  },
  closed,
);

export const DataAttemptBodySchema = Type.Object(
  {
    answers: Type.Record(
      Type.String({ pattern: '^[a-z0-9_]{1,40}$' }),
      Type.String({ maxLength: DATA_LIMITS.answerChars }),
      // a name that does not match is removed, never passed on with an unchecked value
      { maxProperties: DATA_LIMITS.answers, additionalProperties: false },
    ),
    requestKey: Type.String({ pattern: '^[A-Za-z0-9_-]{8,64}$' }),
  },
  closed,
);
export const DataAttemptSchema = Type.Object(
  {
    id: Id,
    correct: Type.Integer(),
    total: Type.Integer(),
    score: Type.Integer(),
    perfect: Type.Boolean(),
    results: Type.Array(Type.Object({ id: Type.String(), correct: Type.Boolean() }, closed)),
    createdAt: DateTime,
  },
  closed,
);
export const DataAttemptResponseSchema = Type.Object(
  {
    attempt: DataAttemptSchema,
    attemptsLeft: Type.Integer(),
    /** replayed: the same requestKey was already recorded (nothing was charged) */
    replayed: Type.Boolean(),
    hints: Nullable(Type.Array(DataHintSchema)),
  },
  closed,
);
export const DataAttemptListSchema = Type.Object(
  { items: Type.Array(DataAttemptSchema), attemptsLeft: Type.Integer() },
  closed,
);
export const DataLeaderboardSchema = Type.Object(
  {
    total: Type.Integer(),
    items: Type.Array(
      Type.Object(
        {
          rank: Type.Integer(),
          name: Type.String(),
          score: Type.Integer(),
          attempts: Type.Integer(),
          me: Type.Boolean(),
        },
        closed,
      ),
    ),
    mine: Nullable(Type.Object({ rank: Type.Integer(), score: Type.Integer() }, closed)),
  },
  closed,
);

// ------------------------------------------------------------------ staff
export const DataManagedChallengeSchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    title: Type.String(),
    brief: Type.String(),
    status: Status,
    attemptsCap: Type.Integer(),
    definitionVersion: Type.Integer(),
    attempts: Type.Integer(),
    updatedAt: DateTime,
  },
  closed,
);
export const DataManagedListSchema = Type.Object(
  {
    items: Type.Array(DataManagedChallengeSchema),
    /** definitions of the code registry that this college has not installed yet */
    available: Type.Array(Type.Object({ key: Type.String(), title: Type.String() }, closed)),
  },
  closed,
);
export const DataChallengeInputSchema = Type.Object(
  { key: Type.String({ pattern: '^[a-z0-9-]{3,60}$' }) },
  closed,
);
export const DataChallengePatchSchema = Type.Object(
  {
    title: Type.Optional(
      Type.String({ minLength: 1, maxLength: DATA_LIMITS.titleChars, pattern: NOT_BLANK }),
    ),
    brief: Type.Optional(Type.String({ maxLength: DATA_LIMITS.briefChars })),
    attemptsCap: Type.Optional(
      Type.Integer({ minimum: DATA_LIMITS.attemptsCap.min, maximum: DATA_LIMITS.attemptsCap.max }),
    ),
    status: Type.Optional(Status),
  },
  { ...closed, minProperties: 1 },
);
export const DataAnswerKeySchema = Type.Object(
  {
    member: Type.Object({ membershipId: Id, name: Type.String() }, closed),
    definitionVersion: Type.Integer(),
    seedVersion: Type.Integer(),
    questions: Type.Array(
      Type.Object({ id: Type.String(), text: Type.String(), expected: Type.String() }, closed),
    ),
    latestAttempt: Nullable(
      Type.Object(
        {
          answers: Type.Record(Type.String(), Type.String()),
          score: Type.Integer(),
          createdAt: DateTime,
        },
        closed,
      ),
    ),
  },
  closed,
);

// ------------------------------------------------------------------ the project inspector
export const ProjectFormatSchema = Type.Union([
  Type.Literal('tmdl_pbir'),
  Type.Literal('tmdl_legacy'),
  Type.Literal('tmsl_pbir'),
  Type.Literal('tmsl_legacy'),
  Type.Literal('unreadable'),
]);
export type ProjectFormat = Static<typeof ProjectFormatSchema>;
export const ProjectCriterionSchema = Type.Object(
  {
    id: Type.String(),
    group: Type.Union([Type.Literal('model'), Type.Literal('measures'), Type.Literal('report')]),
    label: Type.String(),
    points: Type.Integer(),
    passed: Type.Boolean(),
    /** what was found, in numbers */
    found: Type.String(),
    /** a plain "how to fix" (shown for a failed criterion) */
    fix: Type.String(),
  },
  closed,
);
export const ProjectReportSchema = Type.Object(
  {
    readable: Type.Boolean(),
    /** why the project could not be read (no score is given then) */
    reason: Nullable(Type.String()),
    summary: Nullable(
      Type.Object(
        {
          tables: Type.Integer(),
          relationships: Type.Integer(),
          measures: Type.Integer(),
          pages: Type.Integer(),
          visuals: Type.Integer(),
          visualTypes: Type.Array(Type.String()),
        },
        closed,
      ),
    ),
    measures: Type.Array(
      Type.Object({ table: Type.String(), name: Type.String(), dax: Type.String() }, closed),
    ),
    criteria: Type.Array(ProjectCriterionSchema),
  },
  closed,
);
export type ProjectReport = Static<typeof ProjectReportSchema>;
export const ProjectCheckSchema = Type.Object(
  {
    id: Id,
    format: ProjectFormatSchema,
    score: Nullable(Type.Integer()),
    fileSha256: Type.String(),
    report: ProjectReportSchema,
    createdAt: DateTime,
  },
  closed,
);
export const ProjectCheckListSchema = Type.Object(
  { items: Type.Array(ProjectCheckSchema) },
  closed,
);

export type DataChallengeSummary = Static<typeof DataChallengeSummarySchema>;
export type DataChallengeList = Static<typeof DataChallengeListSchema>;
export type DataChallengeDetail = Static<typeof DataChallengeDetailSchema>;
export type DataAttemptBody = Static<typeof DataAttemptBodySchema>;
export type DataAttempt = Static<typeof DataAttemptSchema>;
export type DataAttemptResponse = Static<typeof DataAttemptResponseSchema>;
export type DataAttemptList = Static<typeof DataAttemptListSchema>;
export type DataLeaderboard = Static<typeof DataLeaderboardSchema>;
export type DataManagedChallenge = Static<typeof DataManagedChallengeSchema>;
export type DataManagedList = Static<typeof DataManagedListSchema>;
export type DataChallengePatch = Static<typeof DataChallengePatchSchema>;
export type DataAnswerKey = Static<typeof DataAnswerKeySchema>;
export type ProjectCheck = Static<typeof ProjectCheckSchema>;
export type ProjectCriterion = Static<typeof ProjectCriterionSchema>;
export type ProjectCheckList = Static<typeof ProjectCheckListSchema>;
export type DataHint = Static<typeof DataHintSchema>;
