import { type Static, Type } from '@sinclair/typebox';
import { ItemVideoSchema } from './video';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends ReturnType<typeof Type.String>>(t: T) => Type.Union([Type.Null(), t]);

export const CONTENT_KINDS = ['text', 'file', 'link', 'video', 'assessment', 'assignment'] as const;
export const ContentKindSchema = Type.Union([
  Type.Literal('text'),
  Type.Literal('file'),
  Type.Literal('link'),
  Type.Literal('video'),
  Type.Literal('assessment'),
  Type.Literal('assignment'),
]);
export type ContentKind = Static<typeof ContentKindSchema>;

export const CompletionRuleSchema = Type.Union([
  Type.Literal('manual'),
  Type.Literal('on_view'),
  Type.Literal('watch'),
  // an assessment or assignment item: done when the learner submits
  Type.Literal('on_submit'),
]);
export type CompletionRule = Static<typeof CompletionRuleSchema>;

/**
 * Rich text is a document TREE (ProseMirror / Tiptap JSON), never HTML. The server accepts only the nodes and
 * marks below (see content.richtext.ts) and the browser renders it with its own React renderer. The schema
 * here is deliberately loose (the allowlist lives in the validator, which also normalises the document).
 */
export const RichTextSchema = Type.Object(
  { type: Type.Literal('doc'), content: Type.Optional(Type.Array(Type.Any())) },
  { additionalProperties: false },
);
export type RichText = Static<typeof RichTextSchema>;

// ------------------------------------------------------------------ the outline
export const OutlineFileSchema = Type.Object({
  id: Id,
  name: Type.String(),
  size: Type.Integer(),
  contentType: Type.String(),
});

export const OutlineItemSchema = Type.Object({
  id: Id,
  moduleId: Id,
  kind: ContentKindSchema,
  title: Type.String(),
  /** Always true for a learner (an unpublished item is not sent to them at all). */
  published: Type.Boolean(),
  /** Counts towards the progress percentages (an optional item does not). */
  required: Type.Boolean(),
  /** What completes it: manual (Mark as done), on_view (opening / downloading it), watch (enough of a video). */
  completion: CompletionRuleSchema,
  /** Editors only: learners have progress on it, so deleting it ARCHIVES it (hidden, progress kept). */
  hasProgress: Type.Boolean(),
  /** When it opens (the later of the item's and its module's date); null = open. */
  availableFrom: Nullable(DateTime),
  /** The learner cannot open it yet: only the title and `availableFrom` are sent. */
  locked: Type.Boolean(),
  /** A learner only: a rule on it (or its module) is set aside for them by an override that is in force. */
  openedForYou: Type.Optional(Type.Boolean()),
  url: Nullable(Type.String()),
  file: Type.Union([Type.Null(), OutlineFileSchema]),
  /** A video item's video (null for other kinds and for a locked item). */
  video: Type.Union([Type.Null(), ItemVideoSchema]),
  /** A text item has a body (fetched with GET .../items/:id; the outline stays small). */
  hasBody: Type.Boolean(),
});
export type OutlineItem = Static<typeof OutlineItemSchema>;

export const OutlineModuleSchema = Type.Object({
  id: Id,
  title: Type.String(),
  published: Type.Boolean(),
  availableFrom: Nullable(DateTime),
  /** Editors only: an item in it has learner progress, so deleting the module ARCHIVES it. */
  hasProgress: Type.Boolean(),
  items: Type.Array(OutlineItemSchema),
});
export type OutlineModule = Static<typeof OutlineModuleSchema>;

export const OutlineSchema = Type.Object({
  offeringId: Id,
  /** What the caller can do with the content: editors see unpublished and locked entries in full. */
  canEdit: Type.Boolean(),
  modules: Type.Array(OutlineModuleSchema),
});
export type OutlineDto = Static<typeof OutlineSchema>;

export const ItemSchema = Type.Object({
  id: Id,
  moduleId: Id,
  kind: ContentKindSchema,
  title: Type.String(),
  published: Type.Boolean(),
  required: Type.Boolean(),
  completion: CompletionRuleSchema,
  availableFrom: Nullable(DateTime),
  locked: Type.Boolean(),
  openedForYou: Type.Optional(Type.Boolean()),
  url: Nullable(Type.String()),
  file: Type.Union([Type.Null(), OutlineFileSchema]),
  video: Type.Union([Type.Null(), ItemVideoSchema]),
  body: Type.Union([Type.Null(), RichTextSchema]),
  updatedAt: DateTime,
});
export type ItemDto = Static<typeof ItemSchema>;

export const ModuleSchema = Type.Object({
  id: Id,
  title: Type.String(),
  published: Type.Boolean(),
  availableFrom: Nullable(DateTime),
});

// ------------------------------------------------------------------ requests
export const OfferingModuleParamsSchema = Type.Object({ id: Id, moduleId: Id });
export const OfferingItemParamsSchema = Type.Object({ id: Id, itemId: Id });

/**
 * Where something goes among its siblings: omitted = at the end, `null` = first, an id = right after that
 * sibling. One value, so a drag-and-drop and a keyboard "move up / down" send the same request.
 */
const After = Type.Optional(Type.Union([Type.Null(), Id]));

export const CreateModuleRequestSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }),
  after: After,
});
export const UpdateModuleRequestSchema = Type.Object({
  title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  published: Type.Optional(Type.Boolean()),
  availableFrom: Type.Optional(Nullable(DateTime)),
});
export const MoveRequestSchema = Type.Object({ after: Type.Union([Type.Null(), Id]) });
export const MoveItemRequestSchema = Type.Object({
  /** the module to move to (default: stay in the same module) */
  moduleId: Type.Optional(Id),
  after: Type.Union([Type.Null(), Id]),
});

export const CreateItemRequestSchema = Type.Object({
  kind: ContentKindSchema,
  title: Type.String({ minLength: 1, maxLength: 200 }),
  body: Type.Optional(RichTextSchema),
  fileId: Type.Optional(Id),
  /** a video item: the READY video (uploaded in this offering by the caller, or already used here) */
  videoId: Type.Optional(Id),
  url: Type.Optional(Type.String({ maxLength: 2000 })),
  published: Type.Optional(Type.Boolean()),
  availableFrom: Type.Optional(Nullable(DateTime)),
  required: Type.Optional(Type.Boolean()),
  completion: Type.Optional(CompletionRuleSchema),
  after: After,
});
export const UpdateItemRequestSchema = Type.Object({
  title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  body: Type.Optional(RichTextSchema),
  fileId: Type.Optional(Id),
  /** replace the video of a video item */
  videoId: Type.Optional(Id),
  url: Type.Optional(Type.String({ maxLength: 2000 })),
  published: Type.Optional(Type.Boolean()),
  availableFrom: Type.Optional(Nullable(DateTime)),
  required: Type.Optional(Type.Boolean()),
  completion: Type.Optional(CompletionRuleSchema),
});

export const CopyContentRequestSchema = Type.Object({
  sourceOfferingId: Id,
  /**
   * Assessments and assignments are copied WITH their dates; every date moves by this many days. Omitted: the difference
   * between the two terms' start dates (what the preview proposes). The instructor can change it.
   */
  shiftDays: Type.Optional(Type.Integer({ minimum: -3650, maximum: 3650 })),
  /** copy the settings but no dates at all (they are set again by hand) */
  clearDates: Type.Optional(Type.Boolean()),
  /**
   * Idempotency: a UUID the client makes once per intended copy. The same key sent again (a double click, a retry after a
   * lost answer) copies nothing more and answers what the first call did; a key reused for a different request is `409`.
   */
  requestKey: Id,
});
export type CopyContentRequest = Static<typeof CopyContentRequestSchema>;

export const CopyPreviewQuerySchema = Type.Object({ sourceOfferingId: Id });
export const CopyPreviewItemSchema = Type.Object({
  kind: Type.Union([Type.Literal('assessment'), Type.Literal('assignment')]),
  title: Type.String(),
  moduleTitle: Type.String(),
  /** the dates as they are now (in the source) */
  opensAt: Nullable(DateTime),
  /** an assessment's close date, an assignment's due date */
  endsAt: Nullable(DateTime),
  /** an assignment's hard cutoff for late work */
  lateCutoffAt: Nullable(DateTime),
  /** the questions (assessment) or the rubric (assignment) come along: only when both offerings are of the SAME course */
  copiesQuestions: Type.Boolean(),
});
export const CopyPreviewSchema = Type.Object({
  source: Type.Object({
    id: Id,
    title: Type.String(),
    termName: Type.String(),
    termStart: Type.String(),
  }),
  target: Type.Object({
    id: Id,
    title: Type.String(),
    termName: Type.String(),
    termStart: Type.String(),
  }),
  /** target term start minus source term start, in days */
  defaultShiftDays: Type.Integer(),
  sameCourse: Type.Boolean(),
  items: Type.Array(CopyPreviewItemSchema),
});
export type CopyPreview = Static<typeof CopyPreviewSchema>;
export type ModuleDto = Static<typeof ModuleSchema>;

export const CopyContentResponseSchema = Type.Object({
  /** done: copied now; queued: a large copy runs in the background (the offering's copyStatus says when it ends) */
  status: Type.Union([Type.Literal('done'), Type.Literal('queued')]),
  modules: Type.Integer(),
  items: Type.Integer(),
  /** assessments and assignments copied with their settings (a queued copy reports 0: the job does it) */
  assessments: Type.Optional(Type.Integer()),
  assignments: Type.Optional(Type.Integer()),
});

export type CopyContentResponse = Static<typeof CopyContentResponseSchema>;
