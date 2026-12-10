import { type Static, type TSchema, Type } from '@sinclair/typebox';
import { DataAnswerKeySchema, DataChallengePatchSchema, DataLeaderboardSchema } from './ailab-data';

// AI Skills Lab part 4 (step 16, docs/ailab.md, ADR 0035): the Security Lab. Everything is simulated and offline. No response here carries an
// expected value (an answer, a vulnerable line, a flag) except the staff answer-key lookup, which is audited and names ONE member's own values.

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const closed = { additionalProperties: false } as const;

export const SECURITY_LIMITS = {
  answerChars: 200,
  answers: 24,
  attemptsListed: 50,
  boardRows: 20,
  flagChars: 80,
  flagWrongLimit: 10,
  flagLockMinutes: 15,
  puzzlesPerChallenge: 4,
} as const;

/** the rules of engagement (ADR 0035): a new text is a new version, and every member accepts it again */
export const SECURITY_RULES_VERSION = 1;
export const SECURITY_RULES = {
  title: 'Rules of engagement',
  points: [
    'Everything in the Security Lab is simulated and offline: the logs, code, files and flags were made for you and describe no real system.',
    'Never scan, probe, test or attack any real system, network, website or person, at college or anywhere else, with anything you learn here.',
    'Work on your own challenge files. Sharing answers or flags does not help: every learner gets different data and different flags.',
    'Misuse removes your access to the lab and may be reported to your college.',
  ],
} as const;

export const SecurityKindSchema = Type.Union([
  Type.Literal('logs'),
  Type.Literal('code_review'),
  Type.Literal('flags'),
  Type.Literal('phishing'),
]);
export type SecurityKind = Static<typeof SecurityKindSchema>;

export const SecurityChallengeParamsSchema = Type.Object({ challengeId: Id }, closed);
export const SecurityFileParamsSchema = Type.Object(
  { challengeId: Id, name: Type.String({ pattern: '^[a-z0-9_.-]{1,60}$', maxLength: 60 }) },
  closed,
);
export const SecurityMemberParamsSchema = Type.Object({ challengeId: Id, memberId: Id }, closed);
export const SecurityPuzzleParamsSchema = Type.Object(
  { challengeId: Id, puzzleId: Type.String({ pattern: '^[a-z0-9_]{1,20}$' }) },
  closed,
);

// ------------------------------------------------------------------ the rules gate
export const SecurityRulesSchema = Type.Object(
  {
    version: Type.Integer(),
    title: Type.String(),
    points: Type.Array(Type.String()),
    accepted: Type.Boolean(),
    acceptedAt: Nullable(DateTime),
  },
  closed,
);
export const SecurityRulesBodySchema = Type.Object(
  { version: Type.Integer({ minimum: 1 }) },
  closed,
);

// ------------------------------------------------------------------ learner
export const SecurityChallengeSummarySchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    kind: SecurityKindSchema,
    title: Type.String(),
    attemptsCap: Type.Integer(),
    attemptsLeft: Type.Integer(),
    bestScore: Nullable(Type.Integer()),
  },
  closed,
);
export const SecurityChallengeListSchema = Type.Object(
  { items: Type.Array(SecurityChallengeSummarySchema) },
  closed,
);

export const SecurityQuestionSchema = Type.Object(
  {
    id: Type.String(),
    kind: Type.Union([Type.Literal('number'), Type.Literal('text')]),
    text: Type.String(),
  },
  closed,
);
export const SecuritySnippetSchema = Type.Object(
  {
    id: Type.String(),
    language: Type.String(),
    title: Type.String(),
    code: Type.Array(Type.String()),
    options: Type.Array(Type.Object({ id: Type.String(), text: Type.String() }, closed)),
    /** the explanation: present only once all three parts were right in an attempt, or the attempts are used up */
    explanation: Nullable(Type.String()),
  },
  closed,
);
export const SecurityPuzzleSchema = Type.Object(
  {
    id: Type.String(),
    title: Type.String(),
    description: Type.String(),
    files: Type.Array(Type.String()),
    solved: Type.Boolean(),
    /** while set and in the future the puzzle accepts no guess */
    lockedUntil: Nullable(DateTime),
    guessesLeft: Type.Integer(),
  },
  closed,
);
export const SecurityChallengeDetailSchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    kind: SecurityKindSchema,
    title: Type.String(),
    brief: Type.String(),
    attemptsCap: Type.Integer(),
    attemptsLeft: Type.Integer(),
    bestScore: Nullable(Type.Integer()),
    files: Type.Array(Type.Object({ name: Type.String() }, closed)),
    /** kind logs */
    questions: Type.Array(SecurityQuestionSchema),
    /** kind code_review */
    classes: Type.Array(Type.Object({ id: Type.String(), label: Type.String() }, closed)),
    snippets: Type.Array(SecuritySnippetSchema),
    /** kind flags */
    puzzles: Type.Array(SecurityPuzzleSchema),
  },
  closed,
);

export const SecurityAttemptBodySchema = Type.Object(
  {
    answers: Type.Record(
      Type.String({ pattern: '^[a-z0-9_.]{1,48}$' }),
      Type.String({ maxLength: SECURITY_LIMITS.answerChars }),
      // a name that does not match is removed, never passed on with an unchecked value
      { maxProperties: SECURITY_LIMITS.answers, additionalProperties: false },
    ),
    requestKey: Type.String({ pattern: '^[A-Za-z0-9_-]{8,64}$' }),
  },
  closed,
);
export const SecurityAttemptSchema = Type.Object(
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
export const SecurityExplanationSchema = Type.Object(
  { snippetId: Type.String(), text: Type.String() },
  closed,
);
export const SecurityAttemptResponseSchema = Type.Object(
  {
    attempt: SecurityAttemptSchema,
    attemptsLeft: Type.Integer(),
    replayed: Type.Boolean(),
    explanations: Type.Array(SecurityExplanationSchema),
  },
  closed,
);
export const SecurityAttemptListSchema = Type.Object(
  { items: Type.Array(SecurityAttemptSchema), attemptsLeft: Type.Integer() },
  closed,
);

export const SecurityFlagBodySchema = Type.Object(
  { flag: Type.String({ minLength: 1, maxLength: SECURITY_LIMITS.flagChars }) },
  closed,
);
export const SecurityFlagResponseSchema = Type.Object(
  {
    puzzleId: Type.String(),
    status: Type.Union([
      Type.Literal('correct'),
      Type.Literal('wrong'),
      Type.Literal('locked'),
      Type.Literal('already_solved'),
    ]),
    guessesLeft: Type.Integer(),
    lockedUntil: Nullable(DateTime),
    /** plain words for the learner */
    message: Type.String(),
  },
  closed,
);

export const SecurityLeaderboardSchema = DataLeaderboardSchema;

// ------------------------------------------------------------------ staff
export const SecurityManagedChallengeSchema = Type.Object(
  {
    id: Id,
    key: Type.String(),
    kind: SecurityKindSchema,
    title: Type.String(),
    brief: Type.String(),
    status: Type.Union([
      Type.Literal('draft'),
      Type.Literal('published'),
      Type.Literal('archived'),
    ]),
    attemptsCap: Type.Integer(),
    definitionVersion: Type.Integer(),
    attempts: Type.Integer(),
    updatedAt: DateTime,
  },
  closed,
);
export const SecurityManagedListSchema = Type.Object(
  {
    items: Type.Array(SecurityManagedChallengeSchema),
    available: Type.Array(
      Type.Object({ key: Type.String(), kind: SecurityKindSchema, title: Type.String() }, closed),
    ),
  },
  closed,
);
export const SecurityChallengeInputSchema = Type.Object(
  { key: Type.String({ pattern: '^[a-z0-9-]{3,60}$' }) },
  closed,
);
export const SecurityChallengePatchSchema = DataChallengePatchSchema;
export const SecurityAnswerKeySchema = DataAnswerKeySchema;

export type SecurityRules = Static<typeof SecurityRulesSchema>;
export type SecurityChallengeList = Static<typeof SecurityChallengeListSchema>;
export type SecurityChallengeDetail = Static<typeof SecurityChallengeDetailSchema>;
export type SecurityAttemptBody = Static<typeof SecurityAttemptBodySchema>;
export type SecurityAttempt = Static<typeof SecurityAttemptSchema>;
export type SecurityAttemptResponse = Static<typeof SecurityAttemptResponseSchema>;
export type SecurityAttemptList = Static<typeof SecurityAttemptListSchema>;
export type SecurityFlagResponse = Static<typeof SecurityFlagResponseSchema>;
export type SecurityManagedChallenge = Static<typeof SecurityManagedChallengeSchema>;
export type SecurityManagedList = Static<typeof SecurityManagedListSchema>;
export type SecurityPuzzle = Static<typeof SecurityPuzzleSchema>;
export type SecuritySnippet = Static<typeof SecuritySnippetSchema>;
