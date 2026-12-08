import { type Static, type TSchema, Type } from '@sinclair/typebox';

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);

// Training programs, batches, skills and unlock rules (step 15, ADR 0028). "program" / "batch" of the ACADEMIC structure already
// exist (academics.ts); these are the TRAINING ones.

export const TrainingPageQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
});
const page = <T extends TSchema>(item: T) =>
  Type.Object({ items: Type.Array(item), nextCursor: Nullable(Type.String()) });

// ------------------------------------------------------------------ skills
export const SkillSchema = Type.Object({
  id: Id,
  key: Type.String(),
  name: Type.String(),
  description: Type.String(),
  origin: Type.Union([
    Type.Literal('tenant'),
    Type.Literal('platform_default'),
    Type.Literal('package'),
  ]),
  archived: Type.Boolean(),
});
export type SkillDto = Static<typeof SkillSchema>;
export const SkillPageSchema = page(SkillSchema);
export type SkillPageDto = Static<typeof SkillPageSchema>;
export const SkillParamsSchema = Type.Object({ skillId: Id });
export const SkillListQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
  includeArchived: Type.Optional(Type.Boolean()),
});
export const SkillInputSchema = Type.Object(
  {
    key: Type.String({ pattern: '^[a-z][a-z0-9_]{1,39}$' }),
    name: Type.String({ minLength: 1, maxLength: 100 }),
    description: Type.Optional(Type.String({ maxLength: 1000 })),
  },
  { additionalProperties: false },
);
export const SkillPatchSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
    description: Type.Optional(Type.String({ maxLength: 1000 })),
    archived: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false, minProperties: 1 },
);
export const SkillDefaultsResultSchema = Type.Object({
  created: Type.Integer(),
  total: Type.Integer(),
});

export const SKILL_TARGET_KINDS = [
  'question',
  'assessment_item',
  'rubric_criterion',
  'content_item',
] as const;
export const SkillTargetKindSchema = Type.Union(SKILL_TARGET_KINDS.map((k) => Type.Literal(k)));
export const SkillTagTargetSchema = Type.Object(
  {
    targetKind: SkillTargetKindSchema,
    targetId: Id,
    /** only for `rubric_criterion`: the criterion id inside the rubric (`targetId` is the rubric) */
    criterionKey: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
  },
  { additionalProperties: false },
);
export const SkillTagsInputSchema = Type.Composite([
  SkillTagTargetSchema,
  Type.Object({
    tags: Type.Array(
      Type.Object(
        { skillId: Id, weight: Type.Integer({ minimum: 1, maximum: 100 }) },
        { additionalProperties: false },
      ),
      { maxItems: 10 },
    ),
  }),
]);
export const SkillTagsQuerySchema = Type.Object({
  targetKind: SkillTargetKindSchema,
  targetId: Id,
  criterionKey: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
});
export const SkillTagsSchema = Type.Object({
  targetKind: SkillTargetKindSchema,
  targetId: Id,
  criterionKey: Nullable(Type.String()),
  tags: Type.Array(
    Type.Object({ skillId: Id, key: Type.String(), name: Type.String(), weight: Type.Integer() }),
  ),
});
export type SkillTagsDto = Static<typeof SkillTagsSchema>;

// ------------------------------------------------------------------ programs
export const ProgramParamsSchema = Type.Object({ programId: Id });
export const StageParamsSchema = Type.Object({ programId: Id, stageId: Id });

export const LevelThresholdSchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 40 }),
    minPercent: Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 }),
  },
  { additionalProperties: false },
);
export const CompletionRulesSchema = Type.Object(
  {
    minLearningPercent: Type.Optional(Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 })),
    mandatoryItemIds: Type.Optional(Type.Array(Id, { maxItems: 50 })),
    practicalItemIds: Type.Optional(Type.Array(Id, { maxItems: 50 })),
    finalPassed: Type.Optional(Type.Boolean()),
    minFinalPercent: Type.Optional(Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 })),
  },
  { additionalProperties: false },
);
export type CompletionRules = Static<typeof CompletionRulesSchema>;

export const ProgramInputSchema = Type.Object(
  {
    requestKey: Id,
    code: Type.String({ pattern: '^[A-Z0-9][A-Z0-9._-]{0,29}$' }),
    title: Type.String({ minLength: 1, maxLength: 200 }),
    description: Type.Optional(Type.String({ maxLength: 5000 })),
    durationWeeks: Type.Optional(Type.Integer({ minimum: 1, maximum: 520 })),
  },
  { additionalProperties: false },
);
export const ProgramPatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    description: Type.Optional(Type.String({ maxLength: 5000 })),
    durationWeeks: Type.Optional(Type.Integer({ minimum: 1, maximum: 520 })),
    status: Type.Optional(
      Type.Union([Type.Literal('draft'), Type.Literal('active'), Type.Literal('archived')]),
    ),
    completionRules: Type.Optional(CompletionRulesSchema),
    levelThresholds: Type.Optional(Type.Array(LevelThresholdSchema, { minItems: 1, maxItems: 6 })),
    finalItemId: Type.Optional(Nullable(Id)),
    requirePlatformApproval: Type.Optional(Type.Boolean()),
    showScoresInVerification: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false, minProperties: 1 },
);
export const ProgramSkillInputSchema = Type.Object(
  {
    skillId: Id,
    levels: Type.Array(LevelThresholdSchema, { minItems: 1, maxItems: 8 }),
    minPercent: Type.Optional(
      Nullable(Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 })),
    ),
  },
  { additionalProperties: false },
);
export const ProgramSkillsInputSchema = Type.Object(
  { skills: Type.Array(ProgramSkillInputSchema, { maxItems: 30 }) },
  { additionalProperties: false },
);

export const StageInputSchema = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: 200 }),
    milestoneItemId: Type.Optional(Nullable(Id)),
    offeringIds: Type.Optional(Type.Array(Id, { maxItems: 20 })),
  },
  { additionalProperties: false },
);
export const StagePatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    milestoneItemId: Type.Optional(Nullable(Id)),
  },
  { additionalProperties: false, minProperties: 1 },
);
export const StageOfferingsInputSchema = Type.Object(
  { offeringIds: Type.Array(Id, { maxItems: 20 }) },
  { additionalProperties: false },
);
export const StageReorderInputSchema = Type.Object(
  { stageIds: Type.Array(Id, { minItems: 1, maxItems: 20 }) },
  { additionalProperties: false },
);

export const ProgramSummarySchema = Type.Object({
  id: Id,
  code: Type.String(),
  title: Type.String(),
  status: Type.String(),
  durationWeeks: Type.Integer(),
  stageCount: Type.Integer(),
  batchCount: Type.Integer(),
  origin: Type.String(),
  createdAt: DateTime,
});
export const ProgramPageSchema = page(ProgramSummarySchema);
export type ProgramPageDto = Static<typeof ProgramPageSchema>;
export const TrainingProgramListQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
  status: Type.Optional(
    Type.Union([Type.Literal('draft'), Type.Literal('active'), Type.Literal('archived')]),
  ),
});
export const ProgramDetailSchema = Type.Object({
  id: Id,
  code: Type.String(),
  title: Type.String(),
  description: Type.String(),
  status: Type.String(),
  durationWeeks: Type.Integer(),
  completionRules: CompletionRulesSchema,
  levelThresholds: Type.Array(LevelThresholdSchema),
  finalItemId: Nullable(Id),
  requirePlatformApproval: Type.Boolean(),
  showScoresInVerification: Type.Boolean(),
  origin: Type.String(),
  packageCode: Nullable(Type.String()),
  packageVersion: Nullable(Type.Integer()),
  stages: Type.Array(
    Type.Object({
      id: Id,
      position: Type.Integer(),
      title: Type.String(),
      milestoneItemId: Nullable(Id),
      offerings: Type.Array(
        Type.Object({ offeringId: Id, courseCode: Type.String(), title: Type.String() }),
      ),
    }),
  ),
  skills: Type.Array(
    Type.Object({
      skillId: Id,
      key: Type.String(),
      name: Type.String(),
      levels: Type.Array(LevelThresholdSchema),
      minPercent: Nullable(Type.Number()),
    }),
  ),
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type ProgramDetail = Static<typeof ProgramDetailSchema>;

// ------------------------------------------------------------------ batches
export const BatchParamsSchema = Type.Object({ batchId: Id });
export const BatchLearnerParamsSchema = Type.Object({ batchId: Id, membershipId: Id });
export const BatchInputSchema = Type.Object(
  {
    requestKey: Id,
    name: Type.String({ minLength: 1, maxLength: 120 }),
    startDate: Type.String({ format: 'date' }),
  },
  { additionalProperties: false },
);
export const BatchPatchSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    startDate: Type.Optional(Type.String({ format: 'date' })),
    status: Type.Optional(
      Type.Union([Type.Literal('planned'), Type.Literal('running'), Type.Literal('closed')]),
    ),
  },
  { additionalProperties: false, minProperties: 1 },
);
export const TrainingBatchSchema = Type.Object({
  id: Id,
  programId: Id,
  name: Type.String(),
  startDate: Type.String({ format: 'date' }),
  status: Type.String(),
  learnerCount: Type.Integer(),
  trainerCount: Type.Integer(),
  createdAt: DateTime,
});
export type TrainingBatchDto = Static<typeof TrainingBatchSchema>;
export const BatchPageSchema = page(TrainingBatchSchema);
export type BatchPageDto = Static<typeof BatchPageSchema>;
export const MAX_BATCH_ENROL = 500;
export const BatchEnrolInputSchema = Type.Object(
  { membershipIds: Type.Array(Id, { minItems: 1, maxItems: MAX_BATCH_ENROL }) },
  { additionalProperties: false },
);
export const BatchEnrolResultSchema = Type.Object({
  enrolled: Type.Integer(),
  alreadyEnrolled: Type.Integer(),
  participationsCreated: Type.Integer(),
  refused: Type.Array(
    Type.Object({
      membershipId: Id,
      reason: Type.Union([Type.Literal('not_a_member'), Type.Literal('not_active')]),
    }),
  ),
});
export const BatchTrainerInputSchema = Type.Object(
  {
    membershipId: Id,
    participation: Type.Union([Type.Literal('instructor'), Type.Literal('assistant')]),
  },
  { additionalProperties: false },
);
export const BatchTrainerResultSchema = Type.Object({ participationsCreated: Type.Integer() });
export const BatchRemoveResultSchema = Type.Object({ participationsClosed: Type.Integer() });
export const BatchLearnerSchema = Type.Object({
  membershipId: Id,
  name: Type.String(),
  email: Type.String(),
  status: Type.String(),
  enrolledAt: DateTime,
});
export const BatchLearnerPageSchema = page(BatchLearnerSchema);
export type BatchLearnerPage = Static<typeof BatchLearnerPageSchema>;
/** the trainers of a batch; a batch has a handful (the list is cut at 200) */
export const BatchTrainerListSchema = Type.Object({
  items: Type.Array(
    Type.Object({
      membershipId: Id,
      name: Type.String(),
      email: Type.String(),
      participation: Type.String(),
    }),
  ),
});
export type BatchTrainerList = Static<typeof BatchTrainerListSchema>;

// ------------------------------------------------------------------ unlock rules (offering scope)
export const UnlockOfferingParamsSchema = Type.Object({ id: Id });
export const UnlockRuleParamsSchema = Type.Object({ id: Id, ruleId: Id });
export const UnlockOverrideParamsSchema = Type.Object({ id: Id, overrideId: Id });
export const UnlockRuleInputSchema = Type.Object(
  {
    targetKind: Type.Union([Type.Literal('module'), Type.Literal('item')]),
    targetId: Id,
    ruleKind: Type.Union([
      Type.Literal('after_complete'),
      Type.Literal('min_score'),
      Type.Literal('date'),
    ]),
    refItemId: Type.Optional(Id),
    minPercent: Type.Optional(Type.Number({ minimum: 0, maximum: 100, multipleOf: 0.01 })),
    unlockAt: Type.Optional(DateTime),
  },
  { additionalProperties: false },
);
export const UnlockRuleSchema = Type.Object({
  id: Id,
  targetKind: Type.String(),
  targetId: Id,
  ruleKind: Type.String(),
  refItemId: Nullable(Id),
  minPercent: Nullable(Type.Number()),
  unlockAt: Nullable(DateTime),
  createdAt: DateTime,
});
export const UnlockRuleListSchema = Type.Object({ items: Type.Array(UnlockRuleSchema) });
export type UnlockRuleList = Static<typeof UnlockRuleListSchema>;
export const UnlockOverrideInputSchema = Type.Object(
  {
    participantId: Id,
    targetKind: Type.Union([Type.Literal('module'), Type.Literal('item')]),
    targetId: Id,
    reason: Type.String({ minLength: 3, maxLength: 500 }),
    // when the override ends by itself; left out: it lasts until somebody revokes it
    expiresAt: Type.Optional(Type.String({ format: 'date-time' })),
  },
  { additionalProperties: false },
);
export const UnlockOverrideSchema = Type.Object({
  id: Id,
  participantId: Id,
  learnerName: Type.String(),
  reason: Type.String(),
  expiresAt: Nullable(DateTime),
  targetKind: Type.String(),
  targetId: Id,
  grantedAt: DateTime,
  revokedAt: Nullable(DateTime),
});

export type UnlockOverrideDto = Static<typeof UnlockOverrideSchema>;
export const UnlockOverrideListSchema = Type.Object({ items: Type.Array(UnlockOverrideSchema) });
export type UnlockOverrideList = Static<typeof UnlockOverrideListSchema>;

// ------------------------------------------------------------------ skill reports (read the stored scores, never recompute)
const SkillScoreSchema = Type.Object({
  skillId: Id,
  key: Type.String(),
  name: Type.String(),
  // exact: num / den; the percent is rounded ONCE (half up, one decimal); null while there is no evidence
  num: Type.String(),
  den: Type.String(),
  evidence: Type.Integer(),
  percent: Nullable(Type.Number()),
  level: Nullable(Type.String()),
  minPercent: Nullable(Type.Number()),
  belowMinimum: Type.Boolean(),
});
export const LearnerSkillsParamsSchema = Type.Object({ programId: Id, membershipId: Id });
export const LearnerSkillsSchema = Type.Object({
  programId: Id,
  membershipId: Id,
  asOf: Nullable(DateTime),
  skills: Type.Array(SkillScoreSchema),
});
export const BatchSkillsSchema = Type.Object({
  batchId: Id,
  asOf: Nullable(DateTime),
  learners: Type.Integer(),
  skills: Type.Array(
    Type.Object({
      skillId: Id,
      key: Type.String(),
      name: Type.String(),
      learnersWithEvidence: Type.Integer(),
      percent: Nullable(Type.Number()),
      minPercent: Nullable(Type.Number()),
      belowMinimum: Type.Integer(),
    }),
  ),
});
export const WeakSkillsQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
});
export const WeakSkillsPageSchema = Type.Object({
  asOf: Nullable(DateTime),
  items: Type.Array(
    Type.Object({
      membershipId: Id,
      displayName: Type.String(),
      weak: Type.Array(
        Type.Object({
          skillId: Id,
          key: Type.String(),
          name: Type.String(),
          percent: Type.Number(),
          minPercent: Type.Number(),
        }),
      ),
    }),
  ),
  nextCursor: Nullable(Type.String()),
});

// ------------------------------------------------------------------ completion evaluation (ADR 0028)
export const EvaluationRuleSchema = Type.Object(
  {
    rule: Type.String(),
    passed: Type.Boolean(),
    required: Type.Any(),
    actual: Type.Any(),
    reason: Type.String(),
  },
  { additionalProperties: true },
);
export const EvaluationSchema = Type.Object({
  evaluationId: Id,
  evaluatedAt: DateTime,
  eligible: Type.Boolean(),
  level: Nullable(Type.String()),
  overall: Nullable(
    Type.Object({ num: Type.String(), den: Type.String(), percent: Type.Number() }),
  ),
  rules: Type.Array(EvaluationRuleSchema),
  // true when the learner's data had not changed since the previous snapshot (nothing new was written)
  unchanged: Type.Optional(Type.Boolean()),
});
export const EvaluationPageSchema = page(EvaluationSchema);
export const BatchEvaluateResultSchema = Type.Object({ queued: Type.Boolean() });
export const ProgramLearnerParamsSchema = Type.Object({ programId: Id, membershipId: Id });

// ------------------------------------------------------------------ certificates (ADR 0028)
export const CertificateStatusSchema = Type.Union([
  Type.Literal('pending_platform'),
  Type.Literal('issued'),
  Type.Literal('revoked'),
]);
export const CertificateSchema = Type.Object({
  id: Id,
  programId: Id,
  programTitle: Type.String(),
  batchId: Id,
  membershipId: Id,
  holderName: Type.String(),
  level: Type.String(),
  /** the public number, written in groups: XXXX-XXXX-XXXX-XXXX-C */
  code: Type.String(),
  status: CertificateStatusSchema,
  issuedAt: DateTime,
  platformApprovedAt: Nullable(DateTime),
  revokedAt: Nullable(DateTime),
  /** administrators only: the owner always sees null */
  revokeReason: Nullable(Type.String()),
  pdfState: Type.Union([
    Type.Literal('none'),
    Type.Literal('pending'),
    Type.Literal('ready'),
    Type.Literal('failed'),
    Type.Literal('purged'),
  ]),
  /** the address a third party opens to check it; the QR code of the PDF holds exactly this string */
  verifyUrl: Type.String(),
});
export type CertificateDto = Static<typeof CertificateSchema>;
export const CertificatePageSchema = page(CertificateSchema);
export type CertificatePageDto = Static<typeof CertificatePageSchema>;
export const CertificateParamsSchema = Type.Object({ certificateId: Id });
export const CertificateApproveInputSchema = Type.Object(
  { requestKey: Id },
  { additionalProperties: false },
);
export const CertificateRevokeInputSchema = Type.Object(
  // at least one character that is not a space: the service trims it and the record refuses an empty reason
  { reason: Type.String({ minLength: 1, maxLength: 1000, pattern: '\\S' }) },
  { additionalProperties: false },
);
export const CertificateListQuerySchema = Type.Object({
  status: Type.Optional(CertificateStatusSchema),
  programId: Type.Optional(Id),
  batchId: Type.Optional(Id),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
});
export const CertificateDownloadSchema = Type.Object({
  url: Type.String(),
  expiresAt: DateTime,
  fileName: Type.String(),
});
export const CertificatePdfQueuedSchema = Type.Object({ queued: Type.Boolean() });
export const CertificateVerifyParamsSchema = Type.Object({ code: Type.String({ maxLength: 64 }) });
export const CertificateVerifySchema = Type.Object({
  status: Type.Union([
    Type.Literal('valid'),
    Type.Literal('revoked'),
    Type.Literal('not_found'),
    Type.Literal('invalid'),
  ]),
  holder: Type.Optional(Type.String()),
  program: Type.Optional(Type.String()),
  level: Type.Optional(Type.String()),
  college: Type.Optional(Type.String()),
  issuedAt: Type.Optional(DateTime),
  revokedAt: Type.Optional(DateTime),
  percent: Type.Optional(Type.Number()),
});
export const PlatformCertificateSchema = Type.Object({
  id: Id,
  tenantSlug: Type.String(),
  programTitle: Type.String(),
  level: Type.String(),
  code: Type.String(),
  issuedAt: DateTime,
  holderName: Type.String(),
});
export const PlatformCertificatePageSchema = page(PlatformCertificateSchema);
export const PlatformCertificateApprovedSchema = Type.Object({
  id: Id,
  status: Type.Literal('issued'),
});

// ------------------------------------------------------------------ the administrator's view of a batch (ADR 0028)
export const MonitorStatusSchema = Type.Union([
  Type.Literal('eligible'),
  Type.Literal('not_eligible'),
  Type.Literal('not_evaluated'),
  Type.Literal('awaiting_platform'),
  Type.Literal('certified'),
  Type.Literal('behind'),
]);
export const BatchMonitorQuerySchema = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  after: Type.Optional(Id),
  status: Type.Optional(MonitorStatusSchema),
});
export const BatchMonitorRowSchema = Type.Object({
  membershipId: Id,
  displayName: Type.String(),
  email: Type.String(),
  completedRequired: Type.Integer(),
  totalRequired: Type.Integer(),
  learningPercent: Nullable(Type.Number()),
  behind: Type.Boolean(),
  evaluation: Nullable(
    Type.Object({
      evaluationId: Id,
      evaluatedAt: DateTime,
      eligible: Type.Boolean(),
      level: Nullable(Type.String()),
      percent: Nullable(Type.Number()),
    }),
  ),
  certificate: Nullable(Type.Object({ id: Id, status: CertificateStatusSchema })),
  notes: Type.Integer(),
});
export const BatchMonitorPageSchema = page(BatchMonitorRowSchema);
export const BatchSummarySchema = Type.Object({
  total: Type.Integer(),
  notEvaluated: Type.Integer(),
  eligibleToCertify: Type.Integer(),
  notEligible: Type.Integer(),
  awaitingPlatform: Type.Integer(),
  certified: Type.Integer(),
  behind: Type.Integer(),
  byLevel: Type.Array(Type.Object({ level: Type.String(), count: Type.Integer() })),
});

export const InterventionKindSchema = Type.Union([
  Type.Literal('call'),
  Type.Literal('meeting'),
  Type.Literal('message'),
  Type.Literal('other'),
]);
export const InterventionInputSchema = Type.Object(
  {
    kind: InterventionKindSchema,
    note: Type.String({ minLength: 1, maxLength: 2000 }),
    followUpOn: Type.Optional(Type.String({ format: 'date' })),
  },
  { additionalProperties: false },
);
export const InterventionSchema = Type.Object({
  id: Id,
  authorName: Type.String(),
  kind: InterventionKindSchema,
  note: Type.String(),
  followUpOn: Nullable(Type.String({ format: 'date' })),
  createdAt: DateTime,
});
export const InterventionPageSchema = page(InterventionSchema);
export const InterventionCreatedSchema = Type.Object({ id: Id, createdAt: DateTime });

// ------------------------------------------------------------------ the learner's own view (screens of the IRC frontend)
const Count = Type.Integer({ minimum: 0 });
export const MyProgramSummarySchema = Type.Object({
  programId: Id,
  code: Type.String(),
  title: Type.String(),
  durationWeeks: Type.Integer(),
  batchName: Type.String(),
  startDate: Type.String({ format: 'date' }),
  // required, published items of the program's courses; done of them
  done: Count,
  total: Count,
});
export type MyProgramSummary = Static<typeof MyProgramSummarySchema>;
export const MyProgramsSchema = Type.Object({ items: Type.Array(MyProgramSummarySchema) });
export type MyPrograms = Static<typeof MyProgramsSchema>;

// why an item is closed: 'release' = its own opening date; the others are the unlock rules of the course
export const ItemLockSchema = Type.Object({
  kind: Type.Union([
    Type.Literal('release'),
    Type.Literal('date'),
    Type.Literal('after_complete'),
    Type.Literal('min_score'),
  ]),
  refTitle: Nullable(Type.String()),
  minPercent: Nullable(Type.Number()),
  at: Nullable(DateTime),
});
export type ItemLock = Static<typeof ItemLockSchema>;
export const MyProgramItemSchema = Type.Object({
  itemId: Id,
  title: Type.String(),
  kind: Type.String(),
  required: Type.Boolean(),
  status: Type.Union([
    Type.Literal('not_started'),
    Type.Literal('in_progress'),
    Type.Literal('completed'),
  ]),
  lock: Nullable(ItemLockSchema),
});
export type MyProgramItem = Static<typeof MyProgramItemSchema>;
export const MyProgramDetailSchema = Type.Object({
  programId: Id,
  code: Type.String(),
  title: Type.String(),
  description: Type.String(),
  durationWeeks: Type.Integer(),
  batchName: Type.String(),
  startDate: Type.String({ format: 'date' }),
  done: Count,
  total: Count,
  placement: Nullable(
    Type.Object({
      offeringId: Id,
      itemId: Id,
      title: Type.String(),
      // handed in at least once
      taken: Type.Boolean(),
    }),
  ),
  stages: Type.Array(
    Type.Object({
      stageId: Id,
      title: Type.String(),
      courses: Type.Array(
        Type.Object({
          offeringId: Id,
          title: Type.String(),
          items: Type.Array(MyProgramItemSchema),
        }),
      ),
    }),
  ),
});
export type MyProgramDetail = Static<typeof MyProgramDetailSchema>;

export const MySkillsSchema = Type.Object({
  programId: Id,
  asOf: Nullable(DateTime),
  skills: Type.Array(SkillScoreSchema),
});
export type MySkills = Static<typeof MySkillsSchema>;
