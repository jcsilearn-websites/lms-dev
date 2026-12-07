import {
  BadgeInputSchema,
  BadgeListSchema,
  BadgeParamsSchema,
  BadgePatchSchema,
  BadgeSchema,
  BoardPageSchema,
  BoardParamsSchema,
  BoardQuerySchema,
  COMMON_ERRORS,
  LeaderboardPreferenceSchema,
  MyBoardsSchema,
  MyRewardsSchema,
  RewardSettingsSchema,
  TrainingPageQuerySchema,
  UpdateRewardSettingsSchema,
  XpLedgerPageSchema,
} from '../../contracts';

const tags = ['rewards'];

export const myRewardsSchema = {
  tags,
  summary: 'My XP, streak and badges',
  response: { 200: MyRewardsSchema, ...COMMON_ERRORS },
};
export const myLedgerSchema = {
  tags,
  summary: 'My XP, one line per award, newest first (keyset)',
  querystring: TrainingPageQuerySchema,
  response: { 200: XpLedgerPageSchema, ...COMMON_ERRORS },
};
export const listBadgesSchema = {
  tags,
  summary: "The college's badges and their rules",
  response: { 200: BadgeListSchema, ...COMMON_ERRORS },
};
export const createBadgeSchema = {
  tags,
  summary: 'Define a badge: a number to reach',
  body: BadgeInputSchema,
  response: { 201: BadgeSchema, ...COMMON_ERRORS },
};
export const patchBadgeSchema = {
  tags,
  summary: 'Rename, change the threshold of, archive or restore a badge',
  params: BadgeParamsSchema,
  body: BadgePatchSchema,
  response: { 200: BadgeSchema, ...COMMON_ERRORS },
};
export const getSettingsSchema = {
  tags,
  summary: 'XP per kind of completion and the daily cap',
  response: { 200: RewardSettingsSchema, ...COMMON_ERRORS },
};
export const patchSettingsSchema = {
  tags,
  summary: 'Change XP per kind of completion or the daily cap',
  body: UpdateRewardSettingsSchema,
  response: { 200: RewardSettingsSchema, ...COMMON_ERRORS },
};
export const myBoardsSchema = {
  tags,
  summary: 'The leaderboards I am on, with my own position',
  response: { 200: MyBoardsSchema, ...COMMON_ERRORS },
};
export const boardSchema = {
  tags,
  summary: 'One leaderboard of a batch or a program, by rank (keyset)',
  params: BoardParamsSchema,
  querystring: BoardQuerySchema,
  response: { 200: BoardPageSchema, ...COMMON_ERRORS },
};
export const getPreferenceSchema = {
  tags,
  summary: 'Is my name shown on leaderboards?',
  response: { 200: LeaderboardPreferenceSchema, ...COMMON_ERRORS },
};
export const setPreferenceSchema = {
  tags,
  summary: 'Show or hide my name on leaderboards (hidden until I ask)',
  body: LeaderboardPreferenceSchema,
  response: { 200: LeaderboardPreferenceSchema, ...COMMON_ERRORS },
};
