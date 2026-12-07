import { type Static, type TSchema, Type } from '@sinclair/typebox';

// XP, streaks, badges, leaderboards, placement tests, recommendations and program analytics (step 15 C, ADR 0030).

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });
const Day = Type.String({ format: 'date' });
const Nullable = <T extends TSchema>(t: T) => Type.Union([Type.Null(), t]);
const Int = (minimum: number, maximum: number) => Type.Integer({ minimum, maximum });
const closed = { additionalProperties: false } as const;
const somePart = { additionalProperties: false, minProperties: 1 } as const;

const XpSourceSchema = Type.Union([
  Type.Literal('item'),
  Type.Literal('assessment'),
  Type.Literal('milestone'),
  Type.Literal('certificate'),
]);

const BadgeMetricSchema = Type.Union([
  Type.Literal('total_xp'),
  Type.Literal('items_completed'),
  Type.Literal('assessments_passed'),
  Type.Literal('milestones'),
  Type.Literal('certificates'),
  Type.Literal('longest_streak'),
]);

// ------------------------------------------------------------------ my XP, streak and badges
export const MyRewardsSchema = Type.Object({
  totalXp: Type.Integer(),
  itemsCompleted: Type.Integer(),
  assessmentsPassed: Type.Integer(),
  milestones: Type.Integer(),
  certificates: Type.Integer(),
  currentStreak: Type.Integer(),
  longestStreak: Type.Integer(),
  lastActiveDay: Nullable(Day),
  // today in the college's time zone, and the missed days the grace rule forgave (newest first, at most 30)
  today: Day,
  forgivenDays: Type.Array(Day),
  badges: Type.Array(
    Type.Object({
      id: Id,
      key: Type.String(),
      name: Type.String(),
      description: Type.String(),
      awardedAt: DateTime,
    }),
  ),
  asOf: Nullable(DateTime),
});
export type MyRewards = Static<typeof MyRewardsSchema>;

export const XpLedgerPageSchema = Type.Object({
  items: Type.Array(
    Type.Object({
      id: Id,
      source: XpSourceSchema,
      sourceId: Id,
      points: Type.Integer(),
      occurredAt: DateTime,
      day: Day,
    }),
  ),
  nextCursor: Nullable(Type.String()),
});
export type XpLedgerPage = Static<typeof XpLedgerPageSchema>;

// ------------------------------------------------------------------ badges and the college's reward rules
export const BadgeSchema = Type.Object({
  id: Id,
  key: Type.String(),
  name: Type.String(),
  description: Type.String(),
  metric: BadgeMetricSchema,
  threshold: Type.Integer(),
  archived: Type.Boolean(),
});
export type BadgeDto = Static<typeof BadgeSchema>;
export const BadgeListSchema = Type.Object({ items: Type.Array(BadgeSchema) });
export const BadgeParamsSchema = Type.Object({ badgeId: Id });
export const BadgeInputSchema = Type.Object(
  {
    key: Type.String({ pattern: '^[a-z0-9][a-z0-9_-]{0,39}$' }),
    name: Type.String({ minLength: 1, maxLength: 80 }),
    description: Type.Optional(Type.String({ maxLength: 300 })),
    metric: BadgeMetricSchema,
    threshold: Int(1, 10_000_000),
  },
  closed,
);
export const BadgePatchSchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
    description: Type.Optional(Type.String({ maxLength: 300 })),
    threshold: Type.Optional(Int(1, 10_000_000)),
    archived: Type.Optional(Type.Boolean()),
  },
  somePart,
);

export const RewardSettingsSchema = Type.Object({
  itemPoints: Type.Integer(),
  assessmentPoints: Type.Integer(),
  milestonePoints: Type.Integer(),
  certificatePoints: Type.Integer(),
  dailyCap: Type.Integer(),
});
export type RewardSettings = Static<typeof RewardSettingsSchema>;
export const UpdateRewardSettingsSchema = Type.Object(
  {
    itemPoints: Type.Optional(Int(0, 1000)),
    assessmentPoints: Type.Optional(Int(0, 5000)),
    milestonePoints: Type.Optional(Int(0, 10_000)),
    certificatePoints: Type.Optional(Int(0, 50_000)),
    dailyCap: Type.Optional(Int(0, 100_000)),
  },
  somePart,
);
export type UpdateRewardSettings = Static<typeof UpdateRewardSettingsSchema>;

// ------------------------------------------------------------------ leaderboards
const BoardKindSchema = Type.Union([Type.Literal('batch'), Type.Literal('program')]);
const BoardPeriodSchema = Type.Union([Type.Literal('week'), Type.Literal('all')]);
const Position = Type.Object({ rank: Type.Integer(), xp: Type.Integer() });

export const MyBoardsSchema = Type.Object({
  boards: Type.Array(
    Type.Object({
      kind: BoardKindSchema,
      boardId: Id,
      title: Type.String(),
      week: Nullable(Position),
      all: Nullable(Position),
      asOf: Nullable(DateTime),
    }),
  ),
});
export type MyBoards = Static<typeof MyBoardsSchema>;
export const BoardParamsSchema = Type.Object({ kind: BoardKindSchema, boardId: Id });
export const BoardQuerySchema = Type.Object({
  period: Type.Optional(BoardPeriodSchema),
  /** the rank after which the page starts (`nextCursor` of the page before) */
  after: Type.Optional(Type.Integer({ minimum: 1 })),
  limit: Type.Optional(Int(1, 100)),
});
export const BoardPageSchema = Type.Object({
  kind: BoardKindSchema,
  boardId: Id,
  period: BoardPeriodSchema,
  asOf: Nullable(DateTime),
  items: Type.Array(
    Type.Object({
      rank: Type.Integer(),
      xp: Type.Integer(),
      /** null: this person has not chosen to be named */
      displayName: Nullable(Type.String()),
      isMe: Type.Boolean(),
    }),
  ),
  nextCursor: Nullable(Type.Integer()),
  me: Nullable(Position),
});
export type BoardPage = Static<typeof BoardPageSchema>;
export const LeaderboardPreferenceSchema = Type.Object({ showName: Type.Boolean() }, closed);
export type LeaderboardPreference = Static<typeof LeaderboardPreferenceSchema>;

// ------------------------------------------------------------------ placement tests and recommendations
export const PlacementParamsSchema = Type.Object({ programId: Id });
export const PlacementInputSchema = Type.Object({ itemId: Nullable(Id) }, closed);
export const PlacementSchema = Type.Object({ programId: Id, itemId: Nullable(Id) });

export const RecommendationSettingsSchema = Type.Object({
  targetPercent: Type.Integer(),
  maxItems: Type.Integer(),
  maxPrograms: Type.Integer(),
  showLocked: Type.Boolean(),
});
export type RecommendationSettings = Static<typeof RecommendationSettingsSchema>;
export const UpdateRecommendationSettingsSchema = Type.Object(
  {
    targetPercent: Type.Optional(Int(1, 100)),
    maxItems: Type.Optional(Int(0, 20)),
    maxPrograms: Type.Optional(Int(0, 10)),
    showLocked: Type.Optional(Type.Boolean()),
  },
  somePart,
);
export type UpdateRecommendationSettings = Static<typeof UpdateRecommendationSettingsSchema>;

export const RecommendationsSchema = Type.Object({
  programId: Id,
  asOf: Nullable(DateTime),
  gaps: Type.Array(
    Type.Object({
      skillId: Id,
      name: Type.String(),
      percent: Nullable(Type.Number()),
      target: Type.Number(),
      source: Nullable(Type.Union([Type.Literal('work'), Type.Literal('placement')])),
      weak: Type.Boolean(),
    }),
  ),
  items: Type.Array(
    Type.Object({
      itemId: Id,
      offeringId: Id,
      title: Type.String(),
      kind: Type.String(),
      skillId: Id,
      locked: Type.Boolean(),
      reason: Type.String(),
    }),
  ),
  programs: Type.Array(
    Type.Object({ programId: Id, title: Type.String(), skillId: Id, reason: Type.String() }),
  ),
});
export type Recommendations = Static<typeof RecommendationsSchema>;

// ------------------------------------------------------------------ program and batch analytics
/** Below this many learners only the head count is returned. */
export const COHORT_MINIMUM = 5;

export const ProgramAnalyticsParamsSchema = Type.Object({ programId: Id });
export const BatchAnalyticsParamsSchema = Type.Object({ batchId: Id });
export const CohortAnalyticsSchema = Type.Object({
  programId: Id,
  batchId: Nullable(Id),
  /** when the numbers were computed; null: not yet */
  asOf: Nullable(DateTime),
  learners: Type.Integer(),
  /** true: fewer learners than the minimum, so nothing but the head count is returned */
  suppressed: Type.Boolean(),
  /** true: a counted member is no longer active; the head count is current, the numbers return after the next refresh */
  updating: Type.Boolean(),
  summary: Nullable(
    Type.Object({
      completed: Type.Integer(),
      completionRate: Type.Number(),
      averageDaysToComplete: Nullable(Type.Number()),
      certificates: Type.Integer(),
      xpTotal: Type.Integer(),
      xpWeek: Type.Integer(),
      activeThisWeek: Type.Integer(),
      onStreak: Type.Integer(),
    }),
  ),
  items: Type.Array(
    Type.Object({
      itemId: Id,
      title: Type.String(),
      completed: Type.Integer(),
      completionRate: Type.Number(),
    }),
  ),
  skills: Type.Array(
    Type.Object({
      skillId: Id,
      name: Type.String(),
      percent: Nullable(Type.Number()),
      learnersWithEvidence: Type.Integer(),
      belowTarget: Type.Integer(),
    }),
  ),
});
export type CohortAnalytics = Static<typeof CohortAnalyticsSchema>;
