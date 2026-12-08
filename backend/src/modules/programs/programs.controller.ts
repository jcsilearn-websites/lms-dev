import type { Static } from '@sinclair/typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  BatchEnrolInputSchema,
  BatchInputSchema,
  BatchLearnerParamsSchema,
  BatchMonitorQuerySchema,
  BatchParamsSchema,
  BatchPatchSchema,
  BatchTrainerInputSchema,
  InterventionInputSchema,
  ProgramInputSchema,
  ProgramLearnerParamsSchema,
  ProgramParamsSchema,
  ProgramPatchSchema,
  ProgramSkillsInputSchema,
  StageInputSchema,
  StageOfferingsInputSchema,
  StageParamsSchema,
  StagePatchSchema,
  StageReorderInputSchema,
  TrainingPageQuerySchema,
  TrainingProgramListQuerySchema,
} from '../../contracts';
import { contextFrom } from '../../core/context';
import type { ProgramsService } from './programs.service';

// Reads the validated request, calls the service, maps the result. No DB access, no rules.
const as = <T>(v: unknown) => v as T;
type P = { Params: Static<typeof ProgramParamsSchema> };
type S = { Params: Static<typeof StageParamsSchema> };
type B = { Params: Static<typeof BatchParamsSchema> };
type L = { Params: Static<typeof BatchLearnerParamsSchema> };
type PL = { Params: Static<typeof ProgramLearnerParamsSchema> };
type Page = { Querystring: Static<typeof TrainingPageQuerySchema> };

export function createProgramsController(deps: { programsService: ProgramsService }) {
  const { programsService: svc } = deps;
  return {
    myPrograms: async (request: FastifyRequest) =>
      as<never>(await svc.myPrograms(contextFrom(request))),
    myProgram: async (request: FastifyRequest<{ Params: { programId: string } }>) =>
      as<never>(await svc.myProgram(contextFrom(request), request.params.programId)),
    createProgram: async (
      request: FastifyRequest<{ Body: Static<typeof ProgramInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply.code(201).send(as<never>(await svc.createProgram(contextFrom(request), request.body))),
    listPrograms: async (
      request: FastifyRequest<{ Querystring: Static<typeof TrainingProgramListQuerySchema> }>,
    ) => as<never>(await svc.listPrograms(contextFrom(request), request.query)),
    getProgram: async (request: FastifyRequest<P>) =>
      as<never>(await svc.getProgram(contextFrom(request), request.params.programId)),
    patchProgram: async (
      request: FastifyRequest<P & { Body: Static<typeof ProgramPatchSchema> }>,
    ) =>
      as<never>(
        await svc.updateProgram(contextFrom(request), request.params.programId, request.body),
      ),
    setSkills: async (
      request: FastifyRequest<P & { Body: Static<typeof ProgramSkillsInputSchema> }>,
    ) =>
      as<never>(
        await svc.setProgramSkills(
          contextFrom(request),
          request.params.programId,
          request.body.skills,
        ),
      ),
    createStage: async (
      request: FastifyRequest<P & { Body: Static<typeof StageInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(
          as<never>(
            await svc.createStage(contextFrom(request), request.params.programId, request.body),
          ),
        ),
    patchStage: async (request: FastifyRequest<S & { Body: Static<typeof StagePatchSchema> }>) =>
      as<never>(
        await svc.updateStage(
          contextFrom(request),
          request.params.programId,
          request.params.stageId,
          request.body,
        ),
      ),
    setStageOfferings: async (
      request: FastifyRequest<S & { Body: Static<typeof StageOfferingsInputSchema> }>,
    ) =>
      as<never>(
        await svc.setStageOfferings(
          contextFrom(request),
          request.params.programId,
          request.params.stageId,
          request.body.offeringIds,
        ),
      ),
    reorderStages: async (
      request: FastifyRequest<P & { Body: Static<typeof StageReorderInputSchema> }>,
    ) =>
      as<never>(
        await svc.reorderStages(
          contextFrom(request),
          request.params.programId,
          request.body.stageIds,
        ),
      ),
    deleteStage: async (request: FastifyRequest<S>) =>
      as<never>(
        await svc.deleteStage(
          contextFrom(request),
          request.params.programId,
          request.params.stageId,
        ),
      ),
    deleteProgram: async (
      request: FastifyRequest<{ Params: { programId: string } }>,
      reply: FastifyReply,
    ) => {
      await svc.deleteProgram(contextFrom(request), request.params.programId);
      return reply.code(204).send();
    },
    createBatch: async (
      request: FastifyRequest<P & { Body: Static<typeof BatchInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(
          as<never>(
            await svc.createBatch(contextFrom(request), request.params.programId, request.body),
          ),
        ),
    listBatches: async (request: FastifyRequest<P & Page>) =>
      as<never>(
        await svc.listBatches(contextFrom(request), request.params.programId, request.query),
      ),
    getBatch: async (request: FastifyRequest<B>) =>
      as<never>(await svc.getBatch(contextFrom(request), request.params.batchId)),
    patchBatch: async (request: FastifyRequest<B & { Body: Static<typeof BatchPatchSchema> }>) =>
      as<never>(await svc.updateBatch(contextFrom(request), request.params.batchId, request.body)),
    enrol: async (request: FastifyRequest<B & { Body: Static<typeof BatchEnrolInputSchema> }>) =>
      as<never>(
        await svc.enrolLearners(
          contextFrom(request),
          request.params.batchId,
          request.body.membershipIds,
        ),
      ),
    removeLearner: async (request: FastifyRequest<L>) =>
      as<never>(
        await svc.removeLearner(
          contextFrom(request),
          request.params.batchId,
          request.params.membershipId,
        ),
      ),
    learners: async (request: FastifyRequest<B & Page>) =>
      as<never>(
        await svc.listLearners(contextFrom(request), request.params.batchId, request.query),
      ),
    trainers: async (request: FastifyRequest<B>) =>
      as<never>(await svc.listTrainers(contextFrom(request), request.params.batchId)),
    addTrainer: async (
      request: FastifyRequest<B & { Body: Static<typeof BatchTrainerInputSchema> }>,
    ) =>
      as<never>(
        await svc.addTrainer(
          contextFrom(request),
          request.params.batchId,
          request.body.membershipId,
          request.body.participation,
        ),
      ),
    removeTrainer: async (request: FastifyRequest<L>, reply: FastifyReply) => {
      await svc.removeTrainer(
        contextFrom(request),
        request.params.batchId,
        request.params.membershipId,
      );
      return reply.code(204).send();
    },
    evaluate: async (request: FastifyRequest<PL>) =>
      as<never>(
        await svc.evaluate(
          contextFrom(request),
          request.params.programId,
          request.params.membershipId,
        ),
      ),
    latestEvaluation: async (request: FastifyRequest<PL>) =>
      as<never>(
        await svc.latestEvaluation(
          contextFrom(request),
          request.params.programId,
          request.params.membershipId,
        ),
      ),
    listEvaluations: async (request: FastifyRequest<PL & Page>) =>
      as<never>(
        await svc.evaluations(
          contextFrom(request),
          request.params.programId,
          request.params.membershipId,
          request.query,
        ),
      ),
    monitor: async (
      request: FastifyRequest<B & { Querystring: Static<typeof BatchMonitorQuerySchema> }>,
    ) => as<never>(await svc.monitor(contextFrom(request), request.params.batchId, request.query)),
    batchSummary: async (request: FastifyRequest<B>) =>
      as<never>(await svc.batchSummary(contextFrom(request), request.params.batchId)),
    addIntervention: async (
      request: FastifyRequest<PL & { Body: Static<typeof InterventionInputSchema> }>,
      reply: FastifyReply,
    ) =>
      reply
        .code(201)
        .send(
          as<never>(
            await svc.addIntervention(
              contextFrom(request),
              request.params.programId,
              request.params.membershipId,
              request.body,
            ),
          ),
        ),
    listInterventions: async (request: FastifyRequest<PL & Page>) =>
      as<never>(
        await svc.interventions(
          contextFrom(request),
          request.params.programId,
          request.params.membershipId,
          request.query,
        ),
      ),
    evaluateBatch: async (request: FastifyRequest<B>, reply: FastifyReply) =>
      reply
        .code(202)
        .send(
          as<never>(await svc.requestBatchEvaluation(contextFrom(request), request.params.batchId)),
        ),
  };
}
export type ProgramsController = ReturnType<typeof createProgramsController>;
