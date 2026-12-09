import { Type } from '@sinclair/typebox';
import {
  AilabSettingsSchema,
  AilabStatusSchema,
  AskBodySchema,
  AskResultSchema,
  COMMON_ERRORS,
  CorpusDetailSchema,
  CorpusInputSchema,
  CorpusListSchema,
  CorpusParamsSchema,
  CorpusPatchSchema,
  CorpusSchema,
  DocumentInputSchema,
  DocumentParamsSchema,
  DocumentPatchSchema,
  DocumentSchema,
  EvaluateResultSchema,
  GoldInputSchema,
  GoldParamsSchema,
  GoldPatchSchema,
  GoldSchema,
  LeaderboardSchema,
  RagParamsSchema,
  SampleBodySchema,
  SampleResultSchema,
  UpdateAilabSettingsSchema,
} from '../../contracts';

const tags = ['ailab'];
const noContent = { 204: Type.Null(), ...COMMON_ERRORS };

export const statusSchema = {
  tags,
  summary: 'Is the AI Skills Lab on for my college, and how many AI calls have I used today?',
  response: { 200: AilabStatusSchema, ...COMMON_ERRORS },
};
export const getSettingsSchema = {
  tags,
  summary: "The college's AI Skills Lab switch and daily call caps",
  response: { 200: AilabSettingsSchema, ...COMMON_ERRORS },
};
export const patchSettingsSchema = {
  tags,
  summary: 'Switch the AI Skills Lab on or off and set the daily call caps',
  body: UpdateAilabSettingsSchema,
  response: { 200: AilabSettingsSchema, ...COMMON_ERRORS },
};

// ---------------------------------------------------------------- RAG, learners
export const listCorporaSchema = {
  tags,
  summary: 'The document collections a learner can experiment with',
  response: { 200: CorpusListSchema, ...COMMON_ERRORS },
};
export const getCorpusSchema = {
  tags,
  summary: 'One collection (no document text, no test question)',
  params: CorpusParamsSchema,
  response: { 200: CorpusSchema, ...COMMON_ERRORS },
};
export const evaluateSchema = {
  tags,
  summary:
    "Score a retrieval setting against the collection's test questions (no AI call; hidden question text stays on the server)",
  params: CorpusParamsSchema,
  body: RagParamsSchema,
  response: { 200: EvaluateResultSchema, ...COMMON_ERRORS },
};
export const askSchema = {
  tags,
  summary: 'Ask the documents a question: retrieve, then one guarded AI call with citations',
  params: CorpusParamsSchema,
  body: AskBodySchema,
  response: { 200: AskResultSchema, ...COMMON_ERRORS },
};
export const leaderboardSchema = {
  tags,
  summary: 'Best retrieval score per learner (names only where the learner chose to show them)',
  params: CorpusParamsSchema,
  response: { 200: LeaderboardSchema, ...COMMON_ERRORS },
};
export const sampleSchema = {
  tags,
  summary: 'Run one prompt a few times at a chosen temperature to see the variance',
  body: SampleBodySchema,
  response: { 200: SampleResultSchema, ...COMMON_ERRORS },
};

// ---------------------------------------------------------------- RAG, staff
export const listManagedSchema = {
  tags,
  summary: 'Every collection of the college, archived ones included',
  response: { 200: CorpusListSchema, ...COMMON_ERRORS },
};
export const detailSchema = {
  tags,
  summary: 'A collection with all its documents and every test question',
  params: CorpusParamsSchema,
  response: { 200: CorpusDetailSchema, ...COMMON_ERRORS },
};
export const createCorpusSchema = {
  tags,
  summary: 'Create a collection',
  body: CorpusInputSchema,
  response: { 201: CorpusSchema, ...COMMON_ERRORS },
};
export const patchCorpusSchema = {
  tags,
  summary: 'Rename, describe, archive or restore a collection',
  params: CorpusParamsSchema,
  body: CorpusPatchSchema,
  response: { 200: CorpusSchema, ...COMMON_ERRORS },
};
export const addDocumentSchema = {
  tags,
  summary: 'Add a document from pasted text',
  params: CorpusParamsSchema,
  body: DocumentInputSchema,
  response: { 201: DocumentSchema, ...COMMON_ERRORS },
};
export const uploadDocumentSchema = {
  tags,
  summary: 'Add a document from a .txt or .md file (multipart)',
  params: CorpusParamsSchema,
  response: { 201: DocumentSchema, ...COMMON_ERRORS },
};
export const patchDocumentSchema = {
  tags,
  summary: 'Edit a document',
  params: DocumentParamsSchema,
  body: DocumentPatchSchema,
  response: { 200: DocumentSchema, ...COMMON_ERRORS },
};
export const deleteDocumentSchema = {
  tags,
  summary: 'Delete a document',
  params: DocumentParamsSchema,
  response: noContent,
};
export const addGoldSchema = {
  tags,
  summary: 'Add a test question with the snippet a good retrieval must find',
  params: CorpusParamsSchema,
  body: GoldInputSchema,
  response: { 201: GoldSchema, ...COMMON_ERRORS },
};
export const patchGoldSchema = {
  tags,
  summary: 'Edit a test question',
  params: GoldParamsSchema,
  body: GoldPatchSchema,
  response: { 200: GoldSchema, ...COMMON_ERRORS },
};
export const deleteGoldSchema = {
  tags,
  summary: 'Delete a test question',
  params: GoldParamsSchema,
  response: noContent,
};
