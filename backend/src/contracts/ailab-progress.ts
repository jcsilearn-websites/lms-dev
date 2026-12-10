import { type Static, type TSchema, Type } from '@sinclair/typebox';

// AI Skills Lab part 4b (step 16, docs/ailab.md, ADR 0036): the learner's progress across the four domains and the staff summary. A LAB level is
// a practice marker for the learner and the college. It is NOT a certificate and nothing in it feeds a skill score, XP or a program (docs/ailab-bridge.md
// is where that is a decision). The summary has no name and no id of any member.

const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const closed = { additionalProperties: false } as const;

/** the named thresholds of the lab level (docs/ailab.md): a challenge counts at 60 for Practitioner and at 80 for Proven */
export const PROGRESS_RULES = {
  practitionerScore: 60,
  provenScore: 80,
  /** Practitioner needs this many challenges at the Practitioner score, or all of them when fewer exist */
  practitionerChallenges: 2,
  /** a domain with fewer members than this who attempted shows only that head count in the staff summary */
  summaryMinMembers: 5,
  /** the histogram has this many buckets: 0-9, 10-19, ... 90-100 */
  histogramBuckets: 10,
} as const;

export const AILAB_DOMAINS = ['llm', 'genai', 'data', 'security'] as const;
export const AilabDomainSchema = Type.Union([
  Type.Literal('llm'),
  Type.Literal('genai'),
  Type.Literal('data'),
  Type.Literal('security'),
]);
export const AILAB_LEVELS = ['not_started', 'aware', 'practitioner', 'proven'] as const;
export const AilabLevelSchema = Type.Union([
  Type.Literal('not_started'),
  Type.Literal('aware'),
  Type.Literal('practitioner'),
  Type.Literal('proven'),
]);
export type AilabDomain = (typeof AILAB_DOMAINS)[number];
export type AilabLevel = (typeof AILAB_LEVELS)[number];

export const ProgressChallengeSchema = Type.Object(
  {
    challengeId: Nullable(Type.String({ format: 'uuid' })),
    title: Type.String(),
    /** the best score of this learner, 0-100, null while there is no attempt */
    best: Nullable(Type.Integer({ minimum: 0, maximum: 100 })),
  },
  closed,
);
export const ProgressDomainSchema = Type.Object(
  {
    domain: AilabDomainSchema,
    published: Type.Integer(),
    attempted: Type.Integer(),
    atLeast60: Type.Integer(),
    atLeast80: Type.Integer(),
    /** the level of the domain; null score when nothing is published */
    level: AilabLevelSchema,
    /** the domain score: the best RAG hit rate (llm), or the mean of the best scores of the published challenges, 0 for one not tried */
    score: Nullable(Type.Integer({ minimum: 0, maximum: 100 })),
    challenges: Type.Array(ProgressChallengeSchema),
    /** security only: the rules of engagement are not accepted yet, so no attempt is counted */
    needsRules: Type.Boolean(),
    /** one plain sentence: what to do next */
    nextStep: Type.String(),
  },
  closed,
);
export const ProgressSchema = Type.Object(
  {
    domains: Type.Array(ProgressDomainSchema),
    practitionerScore: Type.Integer(),
    provenScore: Type.Integer(),
  },
  closed,
);

export const SummaryDomainSchema = Type.Object(
  {
    domain: AilabDomainSchema,
    published: Type.Integer(),
    /** members who attempted at least one published challenge of the domain */
    attempted: Type.Integer(),
    /** true below the minimum: only `attempted` is shown, everything else is null */
    suppressed: Type.Boolean(),
    practitioner: Nullable(Type.Integer()),
    proven: Nullable(Type.Integer()),
    averageBest: Nullable(Type.Integer({ minimum: 0, maximum: 100 })),
    /** members per score bucket (0-9 ... 90-100) of those who attempted */
    histogram: Nullable(Type.Array(Type.Integer(), { minItems: 10, maxItems: 10 })),
  },
  closed,
);
export const SummarySchema = Type.Object(
  {
    asOf: DateTime,
    scope: Type.Literal('college'),
    members: Type.Integer(),
    minMembers: Type.Integer(),
    domains: Type.Array(SummaryDomainSchema),
  },
  closed,
);

export type Progress = Static<typeof ProgressSchema>;
export type ProgressDomain = Static<typeof ProgressDomainSchema>;
export type Summary = Static<typeof SummarySchema>;
export type SummaryDomain = Static<typeof SummaryDomainSchema>;
