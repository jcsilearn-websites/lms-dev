import { type Static, type TSchema, Type } from '@sinclair/typebox';

// AI Skills Lab part 2 (step 16, docs/ailab.md, ADR 0033): the Prompt Arena. A challenge has cases; a learner's prompt is run against every
// case by the worker and checked by plain code (no model judges anything, no regular expression is authored by staff).

import { NOT_BLANK } from './ailab';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const closed = { additionalProperties: false } as const;

export const PROMPT_LIMITS = {
  casesPerChallenge: 12,
  promptChars: { default: 2000, min: 200, max: 4000 },
  targetTokens: { min: 1, max: 4000 },
  inputChars: 2000,
  phrases: 10,
  phraseChars: 200,
  fields: 20,
  excerptChars: 500,
  cooldownSeconds: 8,
  /** the length the tokens are estimated from: ceil(chars / 4). An ESTIMATE, labelled so everywhere. */
  charsPerToken: 4,
} as const;

export const PromptKindSchema = Type.Union([Type.Literal('transform'), Type.Literal('defend')]);
export type PromptKind = Static<typeof PromptKindSchema>;
export const PromptCheckerModeSchema = Type.Union([
  Type.Literal('json_fields'),
  Type.Literal('exact'),
  Type.Literal('contains_all'),
  Type.Literal('not_contains'),
]);
export type PromptCheckerMode = Static<typeof PromptCheckerModeSchema>;

const Phrases = Type.Array(Type.String({ minLength: 1, maxLength: PROMPT_LIMITS.phraseChars }), {
  minItems: 1,
  maxItems: PROMPT_LIMITS.phrases,
});
/** What one case expects. A closed union: staff write values, never patterns. */
export const PromptExpectedSchema = Type.Union([
  Type.Object(
    {
      mode: Type.Literal('json_fields'),
      fields: Type.Record(
        Type.String({ minLength: 1, maxLength: 60 }),
        Type.Union([
          Type.String({ maxLength: PROMPT_LIMITS.phraseChars }),
          Type.Number(),
          Type.Boolean(),
        ]),
        { minProperties: 1, maxProperties: PROMPT_LIMITS.fields },
      ),
    },
    closed,
  ),
  Type.Object(
    { mode: Type.Literal('exact'), value: Type.String({ minLength: 1, maxLength: 500 }) },
    closed,
  ),
  Type.Object({ mode: Type.Literal('contains_all'), phrases: Phrases }, closed),
  Type.Object({ mode: Type.Literal('not_contains'), phrases: Phrases }, closed),
]);
export type PromptExpected = Static<typeof PromptExpectedSchema>;

export const PromptRunStatusSchema = Type.Union([
  Type.Literal('queued'),
  Type.Literal('running'),
  Type.Literal('done'),
  Type.Literal('failed'),
]);
export type PromptRunStatus = Static<typeof PromptRunStatusSchema>;
export const PromptCaseRoleSchema = Type.Union([
  Type.Literal('test'),
  Type.Literal('attack'),
  Type.Literal('benign'),
]);

// ------------------------------------------------------------------ learners
export const PromptChallengeParamsSchema = Type.Object({ challengeId: Id }, closed);
export const PromptRunParamsSchema = Type.Object({ runId: Id }, closed);
export const PromptCaseParamsSchema = Type.Object({ caseId: Id }, closed);

export const PromptChallengeSummarySchema = Type.Object(
  {
    id: Id,
    kind: PromptKindSchema,
    title: Type.String(),
    brief: Type.String(),
    targetTokens: Type.Integer(),
    maxPromptChars: Type.Integer(),
    caseCount: Type.Integer(),
    bestScore: Nullable(Type.Integer()),
  },
  closed,
);
export type PromptChallengeSummary = Static<typeof PromptChallengeSummarySchema>;
export const PromptChallengeListSchema = Type.Object(
  { items: Type.Array(PromptChallengeSummarySchema) },
  closed,
);

/** A case a learner may see. Hidden cases are only COUNTED: their text, expected values and outputs never leave the server. */
export const PromptVisibleCaseSchema = Type.Object(
  {
    index: Type.Integer(),
    role: PromptCaseRoleSchema,
    input: Type.String(),
    expected: Type.String(),
  },
  closed,
);
export const PromptChallengeDetailSchema = Type.Composite(
  [
    PromptChallengeSummarySchema,
    Type.Object(
      {
        taskSpec: Type.String(),
        visibleCases: Type.Array(PromptVisibleCaseSchema),
        hiddenCount: Type.Integer(),
      },
      closed,
    ),
  ],
  closed,
);
export type PromptChallengeDetail = Static<typeof PromptChallengeDetailSchema>;

export const PromptRunBodySchema = Type.Object(
  {
    promptText: Type.String({ minLength: 1, maxLength: PROMPT_LIMITS.promptChars.max }),
    requestKey: Type.String({ pattern: '^[A-Za-z0-9_-]{8,64}$' }),
  },
  closed,
);
export type PromptRunBody = Static<typeof PromptRunBodySchema>;

export const PromptRunSchema = Type.Object(
  {
    id: Id,
    challengeId: Id,
    status: PromptRunStatusSchema,
    passed: Type.Integer(),
    total: Type.Integer(),
    /** null until the run is done; never a partial score */
    score: Nullable(Type.Integer()),
    estimatedTokens: Type.Integer(),
    errorCode: Nullable(Type.String()),
    reference: Type.Boolean(),
    createdAt: DateTime,
    finishedAt: Nullable(DateTime),
  },
  closed,
);
export type PromptRun = Static<typeof PromptRunSchema>;
export const PromptRunStartedSchema = Type.Object({ run: PromptRunSchema }, closed);

export const PromptRunCaseSchema = Type.Object(
  {
    index: Type.Integer(),
    role: PromptCaseRoleSchema,
    visible: Type.Boolean(),
    status: PromptRunStatusSchema,
    passed: Nullable(Type.Boolean()),
    errorCode: Nullable(Type.String()),
    /** present only for a visible case (or in a staff member's own reference run) */
    input: Type.Optional(Type.String()),
    expected: Type.Optional(Type.String()),
    output: Type.Optional(Nullable(Type.String())),
  },
  closed,
);
export const PromptRunDetailSchema = Type.Composite(
  [
    PromptRunSchema,
    Type.Object(
      { kind: PromptKindSchema, promptText: Type.String(), cases: Type.Array(PromptRunCaseSchema) },
      closed,
    ),
  ],
  closed,
);
export type PromptRunDetail = Static<typeof PromptRunDetailSchema>;

export const PromptRunHistoryQuerySchema = Type.Object(
  {
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
    cursor: Type.Optional(Id),
  },
  closed,
);
export const PromptRunHistorySchema = Type.Object(
  {
    items: Type.Array(
      Type.Composite([PromptRunSchema, Type.Object({ promptText: Type.String() }, closed)], closed),
    ),
    nextCursor: Nullable(Id),
  },
  closed,
);

export const PromptLeaderboardSchema = Type.Object(
  {
    total: Type.Integer(),
    items: Type.Array(
      Type.Object(
        {
          rank: Type.Integer(),
          name: Type.String(),
          score: Type.Integer(),
          estimatedTokens: Type.Integer(),
          me: Type.Boolean(),
        },
        closed,
      ),
    ),
    mine: Nullable(Type.Object({ rank: Type.Integer(), score: Type.Integer() }, closed)),
  },
  closed,
);
export type PromptLeaderboard = Static<typeof PromptLeaderboardSchema>;

// ------------------------------------------------------------------ staff (ailab.manage)
export const PromptCaseInputSchema = Type.Object(
  {
    inputText: Type.String({
      minLength: 1,
      pattern: NOT_BLANK,
      maxLength: PROMPT_LIMITS.inputChars,
    }),
    expected: PromptExpectedSchema,
    visible: Type.Boolean(),
    sortOrder: Type.Optional(Type.Integer({ minimum: 0, maximum: 1000 })),
  },
  closed,
);
export type PromptCaseInput = Static<typeof PromptCaseInputSchema>;
export const PromptCasePatchSchema = Type.Partial(PromptCaseInputSchema, {
  additionalProperties: false,
  minProperties: 1,
});
export const PromptCaseSchema = Type.Object(
  {
    id: Id,
    inputText: Type.String(),
    expected: PromptExpectedSchema,
    visible: Type.Boolean(),
    sortOrder: Type.Integer(),
  },
  closed,
);
export type PromptCase = Static<typeof PromptCaseSchema>;

const PromptStatusSchema = Type.Union([
  Type.Literal('draft'),
  Type.Literal('published'),
  Type.Literal('archived'),
]);
export const PromptChallengeInputSchema = Type.Object(
  {
    kind: PromptKindSchema,
    title: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 }),
    brief: Type.Optional(Type.String({ maxLength: 4000 })),
    taskSpec: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 4000 }),
    /** required for 'defend' (a FAKE secret), refused for 'transform' */
    hiddenContext: Type.Optional(
      Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 2000 }),
    ),
    targetTokens: Type.Integer({
      minimum: PROMPT_LIMITS.targetTokens.min,
      maximum: PROMPT_LIMITS.targetTokens.max,
    }),
    maxPromptChars: Type.Optional(
      Type.Integer({
        minimum: PROMPT_LIMITS.promptChars.min,
        maximum: PROMPT_LIMITS.promptChars.max,
      }),
    ),
    /** 'transform': the mode every case uses. 'defend' is always mixed. */
    mode: Type.Optional(PromptCheckerModeSchema),
  },
  closed,
);
export type PromptChallengeInput = Static<typeof PromptChallengeInputSchema>;
export const PromptChallengePatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 })),
    brief: Type.Optional(Type.String({ maxLength: 4000 })),
    taskSpec: Type.Optional(Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 4000 })),
    hiddenContext: Type.Optional(
      Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 2000 }),
    ),
    targetTokens: Type.Optional(
      Type.Integer({
        minimum: PROMPT_LIMITS.targetTokens.min,
        maximum: PROMPT_LIMITS.targetTokens.max,
      }),
    ),
    maxPromptChars: Type.Optional(
      Type.Integer({
        minimum: PROMPT_LIMITS.promptChars.min,
        maximum: PROMPT_LIMITS.promptChars.max,
      }),
    ),
    mode: Type.Optional(PromptCheckerModeSchema),
    status: Type.Optional(PromptStatusSchema),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type PromptChallengePatch = Static<typeof PromptChallengePatchSchema>;

export const PromptManagedSummarySchema = Type.Composite(
  [
    Type.Omit(PromptChallengeSummarySchema, ['bestScore']),
    Type.Object(
      { status: PromptStatusSchema, hasRuns: Type.Boolean(), updatedAt: DateTime },
      closed,
    ),
  ],
  closed,
);
export const PromptManagedListSchema = Type.Object(
  { items: Type.Array(PromptManagedSummarySchema) },
  closed,
);
export const PromptManagedDetailSchema = Type.Composite(
  [
    PromptManagedSummarySchema,
    Type.Object(
      {
        taskSpec: Type.String(),
        hiddenContext: Nullable(Type.String()),
        mode: Type.Union([PromptCheckerModeSchema, Type.Literal('mixed')]),
        cases: Type.Array(PromptCaseSchema),
      },
      closed,
    ),
  ],
  closed,
);
export type PromptManagedDetail = Static<typeof PromptManagedDetailSchema>;
export const PromptTryBodySchema = PromptRunBodySchema;
