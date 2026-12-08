import {
  BatchEnrolInputSchema,
  BatchEnrolResultSchema,
  BatchEvaluateResultSchema,
  BatchInputSchema,
  BatchLearnerPageSchema,
  BatchLearnerParamsSchema,
  BatchMonitorPageSchema,
  BatchMonitorQuerySchema,
  BatchPageSchema,
  BatchParamsSchema,
  BatchPatchSchema,
  BatchRemoveResultSchema,
  BatchSummarySchema,
  BatchTrainerInputSchema,
  BatchTrainerListSchema,
  BatchTrainerResultSchema,
  COMMON_ERRORS,
  TrainingPageQuerySchema as EvalPageQuerySchema,
  EvaluationPageSchema,
  EvaluationSchema,
  InterventionCreatedSchema,
  InterventionInputSchema,
  InterventionPageSchema,
  MyProgramDetailSchema,
  MyProgramsSchema,
  ProgramDetailSchema,
  ProgramInputSchema,
  ProgramLearnerParamsSchema,
  ProgramPageSchema,
  ProgramParamsSchema,
  ProgramPatchSchema,
  ProgramSkillsInputSchema,
  StageInputSchema,
  StageOfferingsInputSchema,
  StageParamsSchema,
  StagePatchSchema,
  StageReorderInputSchema,
  TrainingBatchSchema,
  TrainingPageQuerySchema,
  TrainingProgramListQuerySchema,
} from '../../contracts';

const tags = ['training'];
const detail = { 200: ProgramDetailSchema, ...COMMON_ERRORS };

export const createProgramSchema = {
  tags,
  summary: 'Create a training program (idempotent by requestKey)',
  body: ProgramInputSchema,
  response: { 201: ProgramDetailSchema, ...COMMON_ERRORS },
};
export const listProgramsSchema = {
  tags,
  summary: 'Training programs (newest first, keyset)',
  querystring: TrainingProgramListQuerySchema,
  response: { 200: ProgramPageSchema, ...COMMON_ERRORS },
};
export const getProgramSchema = {
  tags,
  summary: 'One training program with stages, offerings and skills',
  params: ProgramParamsSchema,
  response: detail,
};
export const patchProgramSchema = {
  tags,
  summary: 'Change a program: title, status, completion rules, level thresholds, final assessment',
  params: ProgramParamsSchema,
  body: ProgramPatchSchema,
  response: detail,
};
export const programSkillsSchema = {
  tags,
  summary: 'Set the skills of a program with their proficiency levels (replaces the list)',
  params: ProgramParamsSchema,
  body: ProgramSkillsInputSchema,
  response: detail,
};
export const createStageSchema = {
  tags,
  summary: 'Add a stage at the end',
  params: ProgramParamsSchema,
  body: StageInputSchema,
  response: { 201: ProgramDetailSchema, ...COMMON_ERRORS },
};
export const patchStageSchema = {
  tags,
  summary: 'Rename a stage or set its milestone assessment',
  params: StageParamsSchema,
  body: StagePatchSchema,
  response: detail,
};
export const stageOfferingsSchema = {
  tags,
  summary: 'Set the offerings of a stage (batch members are enrolled in them)',
  params: StageParamsSchema,
  body: StageOfferingsInputSchema,
  response: detail,
};
export const reorderStagesSchema = {
  tags,
  summary: 'Reorder the stages',
  params: ProgramParamsSchema,
  body: StageReorderInputSchema,
  response: detail,
};
export const deleteStageSchema = {
  tags,
  summary: 'Remove a stage (only while the program has no batch)',
  params: StageParamsSchema,
  response: detail,
};
export const deleteProgramSchema = {
  tags,
  summary: 'Delete a program (soft; refused while learners are enrolled)',
  params: ProgramParamsSchema,
  response: { 204: { type: 'null' }, ...COMMON_ERRORS },
};
export const createBatchSchema = {
  tags,
  summary: 'Create a batch (cohort) of a program (idempotent by requestKey)',
  params: ProgramParamsSchema,
  body: BatchInputSchema,
  response: { 201: TrainingBatchSchema, ...COMMON_ERRORS },
};
export const listBatchesSchema = {
  tags,
  summary: 'The batches of a program',
  params: ProgramParamsSchema,
  querystring: TrainingPageQuerySchema,
  response: { 200: BatchPageSchema, ...COMMON_ERRORS },
};
export const getBatchSchema = {
  tags,
  summary: 'One batch',
  params: BatchParamsSchema,
  response: { 200: TrainingBatchSchema, ...COMMON_ERRORS },
};
export const patchBatchSchema = {
  tags,
  summary: 'Rename, move or close a batch',
  params: BatchParamsSchema,
  body: BatchPatchSchema,
  response: { 200: TrainingBatchSchema, ...COMMON_ERRORS },
};
export const enrolSchema = {
  tags,
  summary: 'Enrol learners in a batch and in every offering of its program',
  params: BatchParamsSchema,
  body: BatchEnrolInputSchema,
  response: { 200: BatchEnrolResultSchema, ...COMMON_ERRORS },
};
export const removeLearnerSchema = {
  tags,
  summary:
    'Remove a learner from a batch (their participation is kept where another batch needs it)',
  params: BatchLearnerParamsSchema,
  response: { 200: BatchRemoveResultSchema, ...COMMON_ERRORS },
};
export const learnersSchema = {
  tags,
  summary: 'The learners of a batch (keyset)',
  params: BatchParamsSchema,
  querystring: TrainingPageQuerySchema,
  response: { 200: BatchLearnerPageSchema, ...COMMON_ERRORS },
};
export const trainersSchema = {
  tags,
  summary: 'The trainers of a batch',
  params: BatchParamsSchema,
  response: { 200: BatchTrainerListSchema, ...COMMON_ERRORS },
};
export const addTrainerSchema = {
  tags,
  summary: 'Add a trainer (instructor or assistant) to a batch',
  params: BatchParamsSchema,
  body: BatchTrainerInputSchema,
  response: { 200: BatchTrainerResultSchema, ...COMMON_ERRORS },
};
export const removeTrainerSchema = {
  tags,
  summary: 'Remove a trainer from a batch',
  params: BatchLearnerParamsSchema,
  response: { 204: { type: 'null' }, ...COMMON_ERRORS },
};

export const evaluateSchema = {
  tags,
  summary:
    'Evaluate one learner against the completion rules now (stores a snapshot with a reason per rule)',
  params: ProgramLearnerParamsSchema,
  response: { 200: EvaluationSchema, ...COMMON_ERRORS },
};
export const latestEvaluationSchema = {
  tags,
  summary: 'The latest stored evaluation of a learner',
  params: ProgramLearnerParamsSchema,
  response: { 200: EvaluationSchema, ...COMMON_ERRORS },
};
export const listEvaluationsSchema = {
  tags,
  summary: 'The evaluation history of a learner, newest first (keyset)',
  params: ProgramLearnerParamsSchema,
  querystring: EvalPageQuerySchema,
  response: { 200: EvaluationPageSchema, ...COMMON_ERRORS },
};
export const evaluateBatchSchema = {
  tags,
  summary: 'Queue the evaluation of every active learner of a batch',
  params: BatchParamsSchema,
  response: { 202: BatchEvaluateResultSchema, ...COMMON_ERRORS },
};
export const monitorSchema = {
  tags,
  summary:
    'The learners of a batch with progress, evaluation, certificate state and the behind flag (keyset, filter by status)',
  params: BatchParamsSchema,
  querystring: BatchMonitorQuerySchema,
  response: { 200: BatchMonitorPageSchema, ...COMMON_ERRORS },
};
export const batchSummarySchema = {
  tags,
  summary:
    'Counts for a batch: ready to certify, not eligible, awaiting the platform, certified, behind',
  params: BatchParamsSchema,
  response: { 200: BatchSummarySchema, ...COMMON_ERRORS },
};
export const addInterventionSchema = {
  tags,
  summary: 'Record an intervention note about a learner (audited without its text)',
  params: ProgramLearnerParamsSchema,
  body: InterventionInputSchema,
  response: { 201: InterventionCreatedSchema, ...COMMON_ERRORS },
};
export const listInterventionsSchema = {
  tags,
  summary: "A learner's intervention notes, newest first (keyset)",
  params: ProgramLearnerParamsSchema,
  querystring: EvalPageQuerySchema,
  response: { 200: InterventionPageSchema, ...COMMON_ERRORS },
};

export const myProgramsSchema = {
  tags,
  summary: 'The training programs the caller is enrolled in, with their progress',
  response: { 200: MyProgramsSchema, ...COMMON_ERRORS },
};
export const myProgramSchema = {
  tags,
  summary:
    "One of the caller's programs: stages, courses, items with progress and what holds a closed item closed",
  params: ProgramParamsSchema,
  response: { 200: MyProgramDetailSchema, ...COMMON_ERRORS },
};
