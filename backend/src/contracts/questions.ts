import { type Static, type TSchema, Type } from '@sinclair/typebox';
import { RichTextSchema } from './content';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);

// The question bank (step 9). Questions belong to a COURSE; editing one adds a VERSION (past attempts keep theirs).
// These DTOs carry the ANSWER KEY: they are only ever sent to instructors, assistants and administrators.

export const QUESTION_TYPES = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'numeric',
  'short_answer',
  'essay',
  'matching',
  'ordering',
  'fill_blank',
  'listening',
  'writing',
  'speaking',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const DifficultySchema = Type.Union([
  Type.Literal('easy'),
  Type.Literal('medium'),
  Type.Literal('hard'),
]);
export type Difficulty = Static<typeof DifficultySchema>;

const TypeField = Type.Union([
  Type.Literal('single_choice'),
  Type.Literal('multiple_choice'),
  Type.Literal('true_false'),
  Type.Literal('numeric'),
  Type.Literal('short_answer'),
  Type.Literal('essay'),
  Type.Literal('matching'),
  Type.Literal('ordering'),
  Type.Literal('fill_blank'),
  Type.Literal('listening'),
  Type.Literal('writing'),
  Type.Literal('speaking'),
]);

export const QuestionTypeSchema = TypeField;

export const MAX_OPTIONS = 10;
export const MAX_QUESTION_IMAGES = 4;

export const QuestionOptionInputSchema = Type.Object({
  /** the id of an option kept from the previous version; omit it for a NEW option (the server draws a random id) */
  id: Type.Optional(Type.String({ minLength: 4, maxLength: 24, pattern: '^[a-z0-9]+$' })),
  text: RichTextSchema,
  correct: Type.Boolean(),
});

export const QuestionImageSchema = Type.Object({
  fileId: Id,
  alt: Type.String({ maxLength: 300 }),
});

// ------------------------------------------------------------------ the parts of the newer types (step 15 B)
export const MAX_PARTS = 20;
export const MIN_SPEAKING_SECONDS = 5;
export const MAX_SPEAKING_SECONDS = 600;
/** listening: the most plays a limited prompt can allow, and the longest transcript */
export const MAX_AUDIO_PLAYS = 10;
export const MAX_TRANSCRIPT_CHARS = 5000;
/** ids are drawn by the server; send one back only to keep that part through an edit */
const PartId = Type.Optional(Type.String({ minLength: 4, maxLength: 24, pattern: '^[a-z0-9]+$' }));
const Accepted = Type.Array(Type.String({ minLength: 1, maxLength: 200 }), {
  minItems: 1,
  maxItems: 30,
});
export const MatchingPairInputSchema = Type.Object({
  id: PartId,
  left: RichTextSchema,
  targetId: PartId,
  right: RichTextSchema,
});
export const TextPartInputSchema = Type.Object({ id: PartId, text: RichTextSchema });
export const BlankInputSchema = Type.Object({
  id: PartId,
  label: Type.Optional(Type.String({ maxLength: 200 })),
  accepted: Accepted,
});
export const ListeningKindSchema = Type.Union([
  Type.Literal('choice'),
  Type.Literal('blank'),
  Type.Literal('text'),
]);
export const ListeningItemInputSchema = Type.Object({
  id: PartId,
  kind: ListeningKindSchema,
  prompt: RichTextSchema,
  /** choice items */
  options: Type.Optional(Type.Array(QuestionOptionInputSchema, { maxItems: MAX_OPTIONS })),
  /** fill-in and short-text items */
  accepted: Type.Optional(Accepted),
});

/** The content of a question (create, or a new version). Which fields apply depends on `type`. */
export const QuestionInputSchema = Type.Object({
  type: TypeField,
  difficulty: Type.Optional(DifficultySchema),
  stem: RichTextSchema,
  options: Type.Optional(Type.Array(QuestionOptionInputSchema, { maxItems: MAX_OPTIONS })),
  images: Type.Optional(Type.Array(QuestionImageSchema, { maxItems: MAX_QUESTION_IMAGES })),
  /** multiple choice: partial credit for the right options picked, minus the wrong ones */
  partialCredit: Type.Optional(Type.Boolean()),
  /** true / false: the right answer */
  trueIsCorrect: Type.Optional(Type.Boolean()),
  /** numeric */
  numeric: Type.Optional(
    Type.Object({
      value: Type.Number(),
      tolerance: Type.Optional(Type.Number({ minimum: 0 })),
      mode: Type.Optional(Type.Union([Type.Literal('absolute'), Type.Literal('percent')])),
    }),
  ),
  /** short answer: accepted answers (normalised exact match) or graded by a person */
  shortAnswer: Type.Optional(
    Type.Object({
      mode: Type.Union([Type.Literal('auto'), Type.Literal('manual')]),
      accepted: Type.Optional(
        Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: 30 }),
      ),
    }),
  ),
  /** matching: the pairs (each left with its right) and extra right-hand entries that match nothing */
  pairs: Type.Optional(Type.Array(MatchingPairInputSchema, { maxItems: MAX_PARTS })),
  distractors: Type.Optional(Type.Array(TextPartInputSchema, { maxItems: MAX_PARTS })),
  /** ordering: the parts in their CORRECT order */
  sequence: Type.Optional(Type.Array(TextPartInputSchema, { maxItems: MAX_PARTS })),
  /** fill in the blanks */
  blanks: Type.Optional(Type.Array(BlankInputSchema, { maxItems: MAX_PARTS })),
  /** fill in the blanks and listening: how typed answers are compared (both default to true) */
  ignoreCase: Type.Optional(Type.Boolean()),
  collapseSpace: Type.Optional(Type.Boolean()),
  /** listening: the audio prompt (an uploaded audio file of the course) and what is asked about it */
  audio: Type.Optional(Type.Object({ fileId: Id })),
  /** listening: how often a learner may play the prompt in one attempt; absent = no limit */
  maxPlays: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_AUDIO_PLAYS })),
  /** listening: the words of the prompt, and whether the learner may open them while answering */
  transcript: Type.Optional(Type.String({ maxLength: MAX_TRANSCRIPT_CHARS })),
  showTranscript: Type.Optional(Type.Boolean()),
  items: Type.Optional(Type.Array(ListeningItemInputSchema, { maxItems: MAX_PARTS })),
  /** writing (required) and speaking (optional): the course rubric the answer is judged by */
  rubricId: Type.Optional(Id),
  /** speaking: the longest recording */
  maxSeconds: Type.Optional(
    Type.Integer({ minimum: MIN_SPEAKING_SECONDS, maximum: MAX_SPEAKING_SECONDS }),
  ),
  /** essay and writing: a soft word limit shown to the learner */
  maxWords: Type.Optional(Type.Integer({ minimum: 1, maximum: 5000 })),
  /** shown with the answers when results are released */
  explanation: Type.Optional(RichTextSchema),
  tags: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 40 }), { maxItems: 10 })),
});
export type QuestionInput = Static<typeof QuestionInputSchema>;

export const QuestionOptionSchema = Type.Object({
  id: Type.String(),
  text: RichTextSchema,
  correct: Type.Boolean(),
});

export const QuestionSchema = Type.Object({
  id: Id,
  courseId: Id,
  status: Type.Union([Type.Literal('active'), Type.Literal('archived')]),
  /** the version shown here and the newest version number */
  version: Type.Integer(),
  latestVersion: Type.Integer(),
  versionId: Id,
  type: TypeField,
  difficulty: DifficultySchema,
  stem: RichTextSchema,
  options: Type.Array(QuestionOptionSchema),
  images: Type.Array(QuestionImageSchema),
  partialCredit: Type.Boolean(),
  trueIsCorrect: Nullable(Type.Boolean()),
  numeric: Nullable(
    Type.Object({
      value: Type.Number(),
      tolerance: Type.Number(),
      mode: Type.Union([Type.Literal('absolute'), Type.Literal('percent')]),
    }),
  ),
  shortAnswer: Nullable(
    Type.Object({
      mode: Type.Union([Type.Literal('auto'), Type.Literal('manual')]),
      accepted: Type.Array(Type.String()),
    }),
  ),
  maxWords: Nullable(Type.Integer()),
  /** present only for the types that have them */
  pairs: Type.Optional(
    Type.Array(
      Type.Object({
        id: Type.String(),
        left: RichTextSchema,
        targetId: Type.String(),
        right: RichTextSchema,
      }),
    ),
  ),
  distractors: Type.Optional(Type.Array(Type.Object({ id: Type.String(), text: RichTextSchema }))),
  sequence: Type.Optional(Type.Array(Type.Object({ id: Type.String(), text: RichTextSchema }))),
  blanks: Type.Optional(
    Type.Array(
      Type.Object({ id: Type.String(), label: Type.String(), accepted: Type.Array(Type.String()) }),
    ),
  ),
  ignoreCase: Type.Optional(Type.Boolean()),
  collapseSpace: Type.Optional(Type.Boolean()),
  audio: Type.Optional(Type.Object({ fileId: Id })),
  maxPlays: Type.Optional(Type.Integer()),
  transcript: Type.Optional(Type.String()),
  showTranscript: Type.Optional(Type.Boolean()),
  items: Type.Optional(
    Type.Array(
      Type.Object({
        id: Type.String(),
        kind: ListeningKindSchema,
        prompt: RichTextSchema,
        options: Type.Array(QuestionOptionSchema),
        accepted: Type.Array(Type.String()),
      }),
    ),
  ),
  rubricId: Type.Optional(Nullable(Id)),
  maxSeconds: Type.Optional(Type.Integer()),
  explanation: Nullable(RichTextSchema),
  tags: Type.Array(Type.String()),
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type QuestionDto = Static<typeof QuestionSchema>;

export const QuestionListQuerySchema = Type.Object({
  type: Type.Optional(TypeField),
  difficulty: Type.Optional(DifficultySchema),
  tag: Type.Optional(Type.String({ maxLength: 40 })),
  status: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('archived')])),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
});
export const QuestionPageSchema = Type.Object({
  items: Type.Array(QuestionSchema),
  nextCursor: Nullable(Id),
});
export type QuestionPage = Static<typeof QuestionPageSchema>;

export const QuestionCourseParamsSchema = Type.Object({ courseId: Id });
export const QuestionParamsSchema = Type.Object({ courseId: Id, questionId: Id });
export const QuestionGetQuerySchema = Type.Object({
  version: Type.Optional(Type.Integer({ minimum: 1 })),
});

export const QuestionVersionSchema = Type.Object({
  version: Type.Integer(),
  versionId: Id,
  current: Type.Boolean(),
  createdAt: DateTime,
  createdByName: Nullable(Type.String()),
});
export const QuestionVersionsSchema = Type.Object({ items: Type.Array(QuestionVersionSchema) });

export const TagsSchema = Type.Object({
  items: Type.Array(Type.Object({ tag: Type.String(), count: Type.Integer() })),
});

// ------------------------------------------------------------------ CSV import (at most 1,000 rows, synchronous)
export const MAX_QUESTION_IMPORT_ROWS = 1000;

export const QuestionImportSchema = Type.Object({
  id: Id,
  courseId: Id,
  fileName: Type.String(),
  status: Type.Union([Type.Literal('staged'), Type.Literal('applied'), Type.Literal('cancelled')]),
  totalRows: Type.Integer(),
  validRows: Type.Integer(),
  invalidRows: Type.Integer(),
  createdCount: Type.Integer(),
  createdAt: DateTime,
});
export type QuestionImportDto = Static<typeof QuestionImportSchema>;

export const QuestionImportParamsSchema = Type.Object({ courseId: Id, importId: Id });
export const QuestionImportRowsQuerySchema = Type.Object({
  status: Type.Optional(Type.Union([Type.Literal('valid'), Type.Literal('invalid')])),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  after: Type.Optional(Type.Integer({ minimum: 0 })),
});
export const QuestionImportRowSchema = Type.Object({
  rowNo: Type.Integer(),
  valid: Type.Boolean(),
  errors: Type.Array(Type.Object({ column: Type.String(), message: Type.String() })),
  question: Type.String(),
  type: Type.String(),
});
export const QuestionImportRowsSchema = Type.Object({
  items: Type.Array(QuestionImportRowSchema),
  nextCursor: Nullable(Type.Integer()),
});
export const ConfirmQuestionImportSchema = Type.Object({
  /** required when some rows are invalid: import the valid ones only */
  skipInvalid: Type.Optional(Type.Boolean()),
});

// ---- bulk import (CSV / XLSX, up to 5,000 rows, done by the worker): validate, look at the errors, confirm (all rows or none)
export const BulkImportSchema = Type.Object({
  id: Id,
  courseId: Id,
  fileName: Type.String(),
  format: Type.Union([Type.Literal('csv'), Type.Literal('xlsx')]),
  status: Type.Union([
    Type.Literal('validating'),
    Type.Literal('validated'),
    Type.Literal('committing'),
    Type.Literal('applied'),
    Type.Literal('cancelled'),
    Type.Literal('failed'),
  ]),
  /** null until the file has been read */
  totalRows: Type.Union([Type.Null(), Type.Integer()]),
  processedRows: Type.Integer(),
  invalidRows: Type.Integer(),
  createdCount: Type.Integer(),
  /** an earlier import of this course that already created exactly these rows */
  duplicateOf: Type.Union([Type.Null(), Id]),
  failure: Type.Union([Type.Null(), Type.String()]),
  createdAt: Type.String({ format: 'date-time' }),
});
export type BulkImportDto = Static<typeof BulkImportSchema>;

export const BulkImportParamsSchema = Type.Object({ courseId: Id, importId: Id });
export const BulkUploadQuerySchema = Type.Object({
  /** one per intended import: the same key with the same file answers with the same import */
  requestKey: Id,
});
export const BulkErrorsQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  after: Type.Optional(Type.Integer({ minimum: 0 })),
});
export const BulkErrorsSchema = Type.Object({
  items: Type.Array(
    Type.Object({
      rowNo: Type.Integer(),
      errors: Type.Array(Type.Object({ column: Type.String(), message: Type.String() })),
    }),
  ),
  nextAfter: Type.Union([Type.Null(), Type.Integer()]),
});
export type BulkErrorsDto = Static<typeof BulkErrorsSchema>;
