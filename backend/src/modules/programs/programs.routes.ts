import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { ProgramsController } from './programs.controller';
import * as s from './programs.schemas';

// URL + method + TypeBox schemas + route declaration only; no logic.
const read = { permission: 'training.read' } as const;
const manage = { permission: 'training.manage' } as const;

export function createProgramsRoutes(deps: {
  programsController: ProgramsController;
}): FastifyPluginAsyncTypebox {
  const { programsController: c } = deps;
  return async (app) => {
    const own = { authenticated: true } as const;
    app.get('/me/programs', { config: own, schema: s.myProgramsSchema }, c.myPrograms);
    app.get('/me/programs/:programId', { config: own, schema: s.myProgramSchema }, c.myProgram);
    app.post(
      '/training-programs',
      { config: manage, schema: s.createProgramSchema },
      c.createProgram,
    );
    app.get('/training-programs', { config: read, schema: s.listProgramsSchema }, c.listPrograms);
    app.get(
      '/training-programs/:programId',
      { config: read, schema: s.getProgramSchema },
      c.getProgram,
    );
    app.patch(
      '/training-programs/:programId',
      { config: manage, schema: s.patchProgramSchema },
      c.patchProgram,
    );
    app.delete(
      '/training-programs/:programId',
      { config: manage, schema: s.deleteProgramSchema },
      c.deleteProgram,
    );
    app.put(
      '/training-programs/:programId/skills',
      { config: manage, schema: s.programSkillsSchema },
      c.setSkills,
    );
    app.post(
      '/training-programs/:programId/stages',
      { config: manage, schema: s.createStageSchema },
      c.createStage,
    );
    app.post(
      '/training-programs/:programId/stages/reorder',
      { config: manage, schema: s.reorderStagesSchema },
      c.reorderStages,
    );
    app.patch(
      '/training-programs/:programId/stages/:stageId',
      { config: manage, schema: s.patchStageSchema },
      c.patchStage,
    );
    app.delete(
      '/training-programs/:programId/stages/:stageId',
      { config: manage, schema: s.deleteStageSchema },
      c.deleteStage,
    );
    app.put(
      '/training-programs/:programId/stages/:stageId/offerings',
      { config: manage, schema: s.stageOfferingsSchema },
      c.setStageOfferings,
    );
    app.post(
      '/training-programs/:programId/batches',
      { config: manage, schema: s.createBatchSchema },
      c.createBatch,
    );
    app.get(
      '/training-programs/:programId/batches',
      { config: read, schema: s.listBatchesSchema },
      c.listBatches,
    );
    app.get('/training-batches/:batchId', { config: read, schema: s.getBatchSchema }, c.getBatch);
    app.patch(
      '/training-batches/:batchId',
      { config: manage, schema: s.patchBatchSchema },
      c.patchBatch,
    );
    app.post(
      '/training-batches/:batchId/learners',
      { config: manage, schema: s.enrolSchema },
      c.enrol,
    );
    app.get(
      '/training-batches/:batchId/learners',
      { config: read, schema: s.learnersSchema },
      c.learners,
    );
    app.delete(
      '/training-batches/:batchId/learners/:membershipId',
      { config: manage, schema: s.removeLearnerSchema },
      c.removeLearner,
    );
    app.get(
      '/training-batches/:batchId/trainers',
      { config: read, schema: s.trainersSchema },
      c.trainers,
    );
    app.post(
      '/training-batches/:batchId/trainers',
      { config: manage, schema: s.addTrainerSchema },
      c.addTrainer,
    );
    app.delete(
      '/training-batches/:batchId/trainers/:membershipId',
      { config: manage, schema: s.removeTrainerSchema },
      c.removeTrainer,
    );
    app.post(
      '/training-programs/:programId/learners/:membershipId/evaluate',
      { config: manage, schema: s.evaluateSchema },
      c.evaluate,
    );
    app.get(
      '/training-programs/:programId/learners/:membershipId/evaluation',
      { config: read, schema: s.latestEvaluationSchema },
      c.latestEvaluation,
    );
    app.get(
      '/training-programs/:programId/learners/:membershipId/evaluations',
      { config: read, schema: s.listEvaluationsSchema },
      c.listEvaluations,
    );
    app.post(
      '/training-batches/:batchId/evaluate',
      { config: manage, schema: s.evaluateBatchSchema },
      c.evaluateBatch,
    );
    app.get(
      '/training-batches/:batchId/monitor',
      { config: read, schema: s.monitorSchema },
      c.monitor,
    );
    app.get(
      '/training-batches/:batchId/summary',
      { config: read, schema: s.batchSummarySchema },
      c.batchSummary,
    );
    app.post(
      '/training-programs/:programId/learners/:membershipId/interventions',
      { config: manage, schema: s.addInterventionSchema },
      c.addIntervention,
    );
    app.get(
      '/training-programs/:programId/learners/:membershipId/interventions',
      { config: read, schema: s.listInterventionsSchema },
      c.listInterventions,
    );
  };
}
