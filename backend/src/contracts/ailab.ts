import { type Static, type TSchema, Type } from '@sinclair/typebox';

// AI Skills Lab (step 16, docs/ailab.md, ADR 0032). Part 1: the shared status and settings, and the LLM Lab (RAG and sampling).

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const closed = { additionalProperties: false } as const;
/** at least one character that is not white space (the database refuses a blank title or text) */
export const NOT_BLANK = '\\S';

export const AILAB_LIMITS = {
  chunkSize: { min: 200, max: 1500, default: 600 },
  overlap: { min: 0, max: 300, default: 50 },
  topK: { min: 1, max: 10, default: 3 },
  documentsPerCorpus: 100,
  documentChars: 50_000,
  questionChars: 500,
  promptChars: 2000,
  sampleRuns: 3,
} as const;

// ------------------------------------------------------------------ status and settings
export const AilabStatusSchema = Type.Object(
  {
    enabled: Type.Boolean(),
    canManage: Type.Boolean(),
    dailyCallsPerMember: Type.Integer(),
    callsUsedToday: Type.Integer(),
    /** false when this deployment has no real model provider (the mock one in production): the pages say so in plain words */
    aiAvailable: Type.Boolean(),
  },
  closed,
);
export type AilabStatus = Static<typeof AilabStatusSchema>;

export const AilabSettingsSchema = Type.Object(
  {
    enabled: Type.Boolean(),
    dailyCallsPerMember: Type.Integer({ minimum: 1, maximum: 1000 }),
    dailyCallsPerTenant: Type.Integer({ minimum: 1, maximum: 100_000 }),
  },
  closed,
);
export type AilabSettings = Static<typeof AilabSettingsSchema>;
export const UpdateAilabSettingsSchema = Type.Partial(AilabSettingsSchema, {
  additionalProperties: false,
  minProperties: 1,
});
export type UpdateAilabSettings = Static<typeof UpdateAilabSettingsSchema>;

// ------------------------------------------------------------------ RAG: corpora, documents, gold questions
export const RagParamsSchema = Type.Object(
  {
    chunkSize: Type.Integer({
      minimum: AILAB_LIMITS.chunkSize.min,
      maximum: AILAB_LIMITS.chunkSize.max,
    }),
    overlap: Type.Integer({ minimum: AILAB_LIMITS.overlap.min, maximum: AILAB_LIMITS.overlap.max }),
    topK: Type.Integer({ minimum: AILAB_LIMITS.topK.min, maximum: AILAB_LIMITS.topK.max }),
  },
  closed,
);
export type RagParams = Static<typeof RagParamsSchema>;

export const CorpusParamsSchema = Type.Object({ corpusId: Id }, closed);
export const DocumentParamsSchema = Type.Object({ documentId: Id }, closed);
export const GoldParamsSchema = Type.Object({ goldId: Id }, closed);

export const CorpusSchema = Type.Object(
  {
    id: Id,
    title: Type.String(),
    description: Type.String(),
    status: Type.Union([Type.Literal('active'), Type.Literal('archived')]),
    documentCount: Type.Integer(),
    goldCount: Type.Integer(),
    visibleGoldCount: Type.Integer(),
    updatedAt: DateTime,
  },
  closed,
);
export type Corpus = Static<typeof CorpusSchema>;
export const CorpusListSchema = Type.Object({ items: Type.Array(CorpusSchema) }, closed);

export const CorpusInputSchema = Type.Object(
  {
    title: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 }),
    description: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  closed,
);
export const CorpusPatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 })),
    description: Type.Optional(Type.String({ maxLength: 2000 })),
    status: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('archived')])),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const DocumentSchema = Type.Object(
  { id: Id, title: Type.String(), body: Type.String(), updatedAt: DateTime },
  closed,
);
export const DocumentInputSchema = Type.Object(
  {
    title: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 }),
    body: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: AILAB_LIMITS.documentChars }),
  },
  closed,
);
export const DocumentPatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: 200 })),
    body: Type.Optional(
      Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: AILAB_LIMITS.documentChars }),
    ),
  },
  { additionalProperties: false, minProperties: 1 },
);

export const GoldSchema = Type.Object(
  { id: Id, question: Type.String(), expectedSnippet: Type.String(), visible: Type.Boolean() },
  closed,
);
export const GoldInputSchema = Type.Object(
  {
    question: Type.String({
      minLength: 1,
      pattern: NOT_BLANK,
      maxLength: AILAB_LIMITS.questionChars,
    }),
    expectedSnippet: Type.String({
      minLength: 1,
      pattern: NOT_BLANK,
      maxLength: AILAB_LIMITS.questionChars,
    }),
    visible: Type.Boolean(),
  },
  closed,
);
export const GoldPatchSchema = Type.Object(
  {
    question: Type.Optional(
      Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: AILAB_LIMITS.questionChars }),
    ),
    expectedSnippet: Type.Optional(
      Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: AILAB_LIMITS.questionChars }),
    ),
    visible: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false, minProperties: 1 },
);

/** Staff view of one corpus: everything, including every gold text. */
export const CorpusDetailSchema = Type.Object(
  {
    corpus: CorpusSchema,
    documents: Type.Array(DocumentSchema),
    gold: Type.Array(GoldSchema),
  },
  closed,
);
export type CorpusDetail = Static<typeof CorpusDetailSchema>;

// ------------------------------------------------------------------ RAG: evaluate, ask, leaderboard
export const EvaluateResultSchema = Type.Object(
  {
    hits: Type.Integer(),
    total: Type.Integer(),
    // one entry per gold question, in a stable order. Text appears ONLY for visible questions: a hidden one is just hit or miss.
    questions: Type.Array(
      Type.Object(
        {
          index: Type.Integer(),
          hit: Type.Boolean(),
          visible: Type.Boolean(),
          question: Nullable(Type.String()),
          expectedSnippet: Nullable(Type.String()),
          chunkPreviews: Nullable(
            Type.Array(Type.Object({ rank: Type.Integer(), preview: Type.String() }, closed)),
          ),
        },
        closed,
      ),
    ),
    chunkCount: Type.Integer(),
  },
  closed,
);
export type EvaluateResult = Static<typeof EvaluateResultSchema>;

export const AskBodySchema = Type.Object(
  {
    question: Type.String({
      minLength: 1,
      pattern: NOT_BLANK,
      maxLength: AILAB_LIMITS.questionChars,
    }),
    ...RagParamsSchema.properties,
  },
  closed,
);
export const AskResultSchema = Type.Object(
  {
    answer: Type.String(),
    cached: Type.Boolean(),
    // the chunks the model was shown, numbered as in the answer's [n] marks
    chunks: Type.Array(
      Type.Object(
        {
          n: Type.Integer(),
          documentTitle: Type.String(),
          text: Type.String(),
          score: Type.Number(),
        },
        closed,
      ),
    ),
    citations: Type.Array(Type.Integer()),
    inputTokens: Type.Integer(),
    outputTokens: Type.Integer(),
  },
  closed,
);
export type AskResult = Static<typeof AskResultSchema>;

export const LeaderboardSchema = Type.Object(
  {
    total: Type.Integer(),
    items: Type.Array(
      Type.Object(
        {
          rank: Type.Integer(),
          name: Type.String(),
          hits: Type.Integer(),
          of: Type.Integer(),
          topK: Type.Integer(),
          chunkSize: Type.Integer(),
          me: Type.Boolean(),
        },
        closed,
      ),
    ),
    mine: Nullable(
      Type.Object({ rank: Type.Integer(), hits: Type.Integer(), of: Type.Integer() }, closed),
    ),
  },
  closed,
);
export type Leaderboard = Static<typeof LeaderboardSchema>;

// ------------------------------------------------------------------ Sampling lab
export const SampleBodySchema = Type.Object(
  {
    prompt: Type.String({ minLength: 1, pattern: NOT_BLANK, maxLength: AILAB_LIMITS.promptChars }),
    temperature: Type.Number({ minimum: 0, maximum: 2 }),
    runs: Type.Integer({ minimum: 1, maximum: AILAB_LIMITS.sampleRuns }),
  },
  closed,
);
export const SampleResultSchema = Type.Object(
  {
    runs: Type.Array(
      Type.Object(
        { text: Type.String(), inputTokens: Type.Integer(), outputTokens: Type.Integer() },
        closed,
      ),
    ),
    callsUsed: Type.Integer(),
    /** set when fewer runs than asked were made: why */
    stopped: Type.Optional(
      Type.Union([
        Type.Literal('budget'),
        Type.Literal('unavailable'),
        Type.Literal('rate_limited'),
      ]),
    ),
  },
  closed,
);
export type SampleResult = Static<typeof SampleResultSchema>;
