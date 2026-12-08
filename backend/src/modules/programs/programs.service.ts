import type {
  CompletionRules,
  MyProgramDetail,
  MyPrograms,
  ProgramDetail,
  TrainingBatchDto,
} from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { BadRequestError, ForbiddenError } from '../../core/errors';
import { buildPage, normalizePage } from '../../core/pagination';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { isUniqueViolation, pgConstraint } from '../../db/pg-errors';
import type { AuditService } from '../audit';
import type { JobsService } from '../jobs';
import {
  BatchClosedError,
  BatchLearnerNotFoundError,
  BatchNameTakenError,
  BatchNotFoundError,
  EvaluationNotFoundError,
  InvalidProgramError,
  LearnerNotActiveError,
  LearnerNotEnrolledError,
  ProgramCodeTakenError,
  ProgramHasBatchesError,
  ProgramHasLearnersError,
  ProgramNotFoundError,
  RequestKeyReusedError,
  StageNotFoundError,
} from './programs.errors';
import type { ProgramsRepository, Row } from './programs.repository';

const uniq = (ids: string[]) => [...new Set(ids)];

function evaluationOf(r: Row) {
  if (r.result === 'program_not_found') throw new ProgramNotFoundError();
  if (r.result === 'not_enrolled') throw new LearnerNotEnrolledError();
  if (r.result === 'not_active') throw new LearnerNotActiveError();
  const o = r.overall as { num: unknown; den: unknown; percent: unknown } | null;
  return {
    evaluationId: String(r.evaluationId),
    evaluatedAt: new Date(r.evaluatedAt as string).toISOString(),
    eligible: r.eligible === true,
    level: (r.level as string | null) ?? null,
    overall: o ? { num: String(o.num), den: String(o.den), percent: Number(o.percent) } : null,
    rules: r.rules as never,
    unchanged: r.unchanged === true,
  };
}
function snapshotOf(x: Row) {
  return {
    evaluationId: String(x.id),
    evaluatedAt: new Date(x.evaluated_at as string | Date).toISOString(),
    eligible: x.eligible === true,
    level: (x.level as string | null) ?? null,
    overall:
      x.den == null ? null : { num: String(x.num), den: String(x.den), percent: Number(x.percent) },
    rules: x.rules as never,
  };
}

export function createProgramsService(deps: {
  db: Pick<Database, 'withTenant'>;
  programsRepo: ProgramsRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  jobsService: Pick<JobsService, 'enqueue'>;
  clock?: () => Date;
}) {
  const { db, programsRepo: repo, auditService: audit, jobsService: jobs } = deps;
  const clock = deps.clock ?? (() => new Date());

  const need = (ctx: RequestContext, permission: 'training.read' | 'training.manage'): string => {
    if (!ctx.tenantId || !can(ctx, permission)) throw new ForbiddenError();
    return ctx.tenantId;
  };

  const record = (
    tx: Parameters<typeof audit.recordIn>[0],
    ctx: RequestContext,
    t: string,
    action: string,
    targetType: string,
    targetId: string,
    metadata: Record<string, unknown> = {},
  ) => audit.recordIn(tx, t, { actorUserId: ctx.userId, action, targetType, targetId, metadata });

  async function detail(
    tx: Parameters<typeof repo.getProgram>[0],
    t: string,
    id: string,
  ): Promise<ProgramDetail> {
    const p = await repo.getProgram(tx, t, id);
    if (!p) throw new ProgramNotFoundError();
    return p as unknown as ProgramDetail;
  }

  function checkLevels(levels: { name: string; minPercent: number }[], path: string) {
    const problems: { path: string; message: string }[] = [];
    for (let i = 1; i < levels.length; i++) {
      const prev = levels[i - 1];
      const cur = levels[i];
      if (prev && cur && cur.minPercent <= prev.minPercent)
        problems.push({ path: `${path}[${i}].minPercent`, message: 'thresholds must increase' });
    }
    if (new Set(levels.map((l) => l.name.toLowerCase())).size !== levels.length)
      problems.push({ path, message: 'level names must differ' });
    if (problems.length > 0) throw new InvalidProgramError(problems);
  }

  async function checkRules(
    tx: Parameters<typeof repo.getProgram>[0],
    t: string,
    programId: string,
    rules: CompletionRules | undefined,
    finalItemId: string | null | undefined,
  ) {
    const problems: { path: string; message: string }[] = [];
    if (rules) {
      const m = uniq(rules.mandatoryItemIds ?? []);
      if (
        m.length > 0 &&
        (await repo.countItemsInProgram(tx, t, programId, m, 'assessment')) !== m.length
      )
        problems.push({
          path: 'completionRules.mandatoryItemIds',
          message: 'each must be an assessment of an offering of this program',
        });
      const p = uniq(rules.practicalItemIds ?? []);
      if (
        p.length > 0 &&
        (await repo.countItemsInProgram(tx, t, programId, p, 'assignment')) !== p.length
      )
        problems.push({
          path: 'completionRules.practicalItemIds',
          message: 'each must be an assignment of an offering of this program',
        });
    }
    if (
      finalItemId &&
      (await repo.countItemsInProgram(tx, t, programId, [finalItemId], 'assessment')) !== 1
    )
      problems.push({
        path: 'finalItemId',
        message: 'must be an assessment of an offering of this program',
      });
    if (problems.length > 0) throw new InvalidProgramError(problems);
  }

  async function checkOfferings(
    tx: Parameters<typeof repo.getProgram>[0],
    t: string,
    ids: string[],
  ) {
    if ((await repo.countOfferings(tx, t, ids)) !== ids.length)
      throw new InvalidProgramError([
        {
          path: 'offeringIds',
          message: 'each must be an existing, not archived offering of this college',
        },
      ]);
  }

  /** the learner's own views: no permission, only the caller's enrolments are ever read */
  const own = (ctx: RequestContext): { t: string; userId: string } => {
    if (!ctx.tenantId || !ctx.userId) throw new ForbiddenError();
    return { t: ctx.tenantId, userId: ctx.userId };
  };

  return {
    async myPrograms(ctx: RequestContext): Promise<MyPrograms> {
      const { t, userId } = own(ctx);
      const rows = await db.withTenant(t, (tx) => repo.myPrograms(tx, t, userId), { userId });
      return { items: rows as unknown as MyPrograms['items'] };
    },

    async myProgram(ctx: RequestContext, programId: string): Promise<MyProgramDetail> {
      const { t, userId } = own(ctx);
      const doc = await db.withTenant(
        t,
        (tx) => repo.myProgram(tx, t, userId, programId, clock()),
        {
          userId,
        },
      );
      // a program you are not in and one that does not exist look the same
      if (!doc) throw new ProgramNotFoundError();
      const detail = doc as unknown as MyProgramDetail;
      // the database writes timestamps with an offset; the contract says date-time in UTC
      for (const stage of detail.stages)
        for (const course of stage.courses)
          for (const item of course.items)
            if (item.lock?.at) item.lock.at = new Date(item.lock.at).toISOString();
      return detail;
    },

    // ------------------------------------------------------------ programs
    async createProgram(
      ctx: RequestContext,
      input: {
        requestKey: string;
        code: string;
        title: string;
        description?: string | undefined;
        durationWeeks?: number | undefined;
      },
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      try {
        return await db.withTenant(t, async (tx) => {
          const id = newId();
          const inserted = await repo.insertProgram(tx, t, {
            id,
            code: input.code,
            title: input.title.trim(),
            description: (input.description ?? '').trim(),
            durationWeeks: input.durationWeeks ?? 12,
            requestKey: input.requestKey,
            userId: ctx.userId,
          });
          if (!inserted) {
            const prev = await repo.programByRequestKey(tx, t, input.requestKey);
            if (!prev || prev.createdBy !== ctx.userId) throw new RequestKeyReusedError();
            return detail(tx, t, prev.id);
          }
          await record(tx, ctx, t, 'training.program.create', 'training_program', id, {
            code: input.code,
          });
          return detail(tx, t, id);
        });
      } catch (err) {
        if (isUniqueViolation(err) && pgConstraint(err) === 'training_programs_code_key')
          throw new ProgramCodeTakenError();
        throw err;
      }
    },

    async listPrograms(
      ctx: RequestContext,
      q: { status?: string | undefined; limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      const rows = await db.withTenant(t, (tx) =>
        repo.listPrograms(tx, t, {
          status: q.status ?? null,
          limit: page.limit,
          after: page.after ?? null,
        }),
      );
      return buildPage(rows as { id: string }[], page.limit);
    },

    async getProgram(ctx: RequestContext, id: string): Promise<ProgramDetail> {
      const t = need(ctx, 'training.read');
      return db.withTenant(t, (tx) => detail(tx, t, id));
    },

    async updateProgram(
      ctx: RequestContext,
      id: string,
      patch: Record<string, unknown>,
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, id))) throw new ProgramNotFoundError();
        if (patch.levelThresholds)
          checkLevels(
            patch.levelThresholds as { name: string; minPercent: number }[],
            'levelThresholds',
          );
        await checkRules(
          tx,
          t,
          id,
          patch.completionRules as CompletionRules | undefined,
          patch.finalItemId as string | null | undefined,
        );
        await repo.updateProgram(tx, t, id, patch);
        await record(tx, ctx, t, 'training.program.update', 'training_program', id, {
          fields: Object.keys(patch),
        });
        return detail(tx, t, id);
      });
    },

    async setProgramSkills(
      ctx: RequestContext,
      id: string,
      skills: {
        skillId: string;
        levels: { name: string; minPercent: number }[];
        minPercent?: number | null | undefined;
      }[],
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, id))) throw new ProgramNotFoundError();
        const ids = skills.map((s) => s.skillId);
        if (uniq(ids).length !== ids.length || (await repo.countSkills(tx, t, ids)) !== ids.length)
          throw new InvalidProgramError([
            {
              path: 'skills',
              message: 'each skill once, and each an active skill of this college',
            },
          ]);
        for (const s of skills) checkLevels(s.levels, 'skills.levels');
        await repo.replaceProgramSkills(
          tx,
          t,
          id,
          skills.map((s) => ({
            skillId: s.skillId,
            levels: s.levels,
            minPercent: s.minPercent ?? null,
          })),
        );
        await record(tx, ctx, t, 'training.program.skills', 'training_program', id, {
          count: skills.length,
        });
        return detail(tx, t, id);
      });
    },

    // ------------------------------------------------------------ stages
    async createStage(
      ctx: RequestContext,
      programId: string,
      input: {
        title: string;
        milestoneItemId?: string | null | undefined;
        offeringIds?: string[] | undefined;
      },
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const offeringIds = uniq(input.offeringIds ?? []);
        await checkOfferings(tx, t, offeringIds);
        const stageId = newId();
        await repo.insertStage(tx, t, {
          id: stageId,
          programId,
          title: input.title.trim(),
          milestoneItemId: null,
        });
        if (offeringIds.length > 0) {
          if ((await repo.replaceStageOfferings(tx, t, programId, stageId, offeringIds)) > 0)
            throw new InvalidProgramError([
              { path: 'offeringIds', message: 'an offering belongs to one stage of a program' },
            ]);
          await repo.applyProgram(tx, t, programId, null);
        }
        if (input.milestoneItemId) {
          if ((await repo.countItemsInStage(tx, t, stageId, input.milestoneItemId)) !== 1)
            throw new InvalidProgramError([
              {
                path: 'milestoneItemId',
                message: 'must be an assessment of an offering of this stage',
              },
            ]);
          await repo.updateStage(tx, t, stageId, { milestoneItemId: input.milestoneItemId });
        }
        await record(tx, ctx, t, 'training.stage.create', 'training_stage', stageId, { programId });
        return detail(tx, t, programId);
      });
    },

    async updateStage(
      ctx: RequestContext,
      programId: string,
      stageId: string,
      patch: { title?: string | undefined; milestoneItemId?: string | null | undefined },
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        if (!(await repo.stageExists(tx, t, programId, stageId))) throw new StageNotFoundError();
        if (
          patch.milestoneItemId &&
          (await repo.countItemsInStage(tx, t, stageId, patch.milestoneItemId)) !== 1
        )
          throw new InvalidProgramError([
            {
              path: 'milestoneItemId',
              message: 'must be an assessment of an offering of this stage',
            },
          ]);
        await repo.updateStage(tx, t, stageId, {
          ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
          ...(patch.milestoneItemId !== undefined
            ? { milestoneItemId: patch.milestoneItemId }
            : {}),
        });
        await record(tx, ctx, t, 'training.stage.update', 'training_stage', stageId, { programId });
        return detail(tx, t, programId);
      });
    },

    async setStageOfferings(
      ctx: RequestContext,
      programId: string,
      stageId: string,
      offeringIds: string[],
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        if (!(await repo.stageExists(tx, t, programId, stageId))) throw new StageNotFoundError();
        const ids = uniq(offeringIds);
        await checkOfferings(tx, t, ids);
        if ((await repo.replaceStageOfferings(tx, t, programId, stageId, ids)) > 0)
          throw new InvalidProgramError([
            { path: 'offeringIds', message: 'an offering belongs to one stage of a program' },
          ]);
        // learners and trainers of the program's batches take part in the new offerings
        const created = await repo.applyProgram(tx, t, programId, null);
        await record(tx, ctx, t, 'training.stage.offerings', 'training_stage', stageId, {
          programId,
          offerings: ids.length,
          participationsCreated: created,
        });
        return detail(tx, t, programId);
      });
    },

    async reorderStages(
      ctx: RequestContext,
      programId: string,
      stageIds: string[],
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const current = await repo.stageIds(tx, t, programId);
        if (
          current.length !== stageIds.length ||
          new Set(stageIds).size !== stageIds.length ||
          !stageIds.every((s) => current.includes(s))
        )
          throw new InvalidProgramError([
            { path: 'stageIds', message: 'list every stage of the program exactly once' },
          ]);
        await repo.reorderStages(tx, t, programId, stageIds);
        await record(tx, ctx, t, 'training.stage.reorder', 'training_program', programId);
        return detail(tx, t, programId);
      });
    },

    async deleteStage(
      ctx: RequestContext,
      programId: string,
      stageId: string,
    ): Promise<ProgramDetail> {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        if (!(await repo.stageExists(tx, t, programId, stageId))) throw new StageNotFoundError();
        if ((await repo.batchCount(tx, t, programId)) > 0) throw new ProgramHasBatchesError();
        await repo.deleteStage(tx, t, programId, stageId);
        await record(tx, ctx, t, 'training.stage.delete', 'training_stage', stageId, { programId });
        return detail(tx, t, programId);
      });
    },

    /**
     * Soft delete: the row stays for the certificates, evaluations and audit entries that point at it. Refused while anybody is
     * enrolled. Closing the batches first takes their row locks, so the count (a later statement) cannot miss an enrolment.
     */
    async deleteProgram(ctx: RequestContext, programId: string): Promise<void> {
      const t = need(ctx, 'training.manage');
      await db.withTenant(t, async (tx) => {
        if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
        await repo.closeBatches(tx, t, programId);
        const learners = await repo.activeLearnerCount(tx, t, programId);
        if (learners > 0) throw new ProgramHasLearnersError(learners);
        await repo.softDeleteProgram(tx, t, programId);
        await record(tx, ctx, t, 'training.program.delete', 'training_program', programId);
      });
    },

    // ------------------------------------------------------------ batches
    async createBatch(
      ctx: RequestContext,
      programId: string,
      input: { requestKey: string; name: string; startDate: string },
    ): Promise<TrainingBatchDto> {
      const t = need(ctx, 'training.manage');
      try {
        return await db.withTenant(t, async (tx) => {
          if (!(await repo.lockProgram(tx, t, programId))) throw new ProgramNotFoundError();
          const id = newId();
          const inserted = await repo.insertBatch(tx, t, {
            id,
            programId,
            name: input.name.trim(),
            startDate: input.startDate,
            requestKey: input.requestKey,
            userId: ctx.userId,
          });
          let batchId = id;
          if (!inserted) {
            const prev = await repo.batchByRequestKey(tx, t, input.requestKey);
            if (!prev || prev.createdBy !== ctx.userId || prev.programId !== programId)
              throw new RequestKeyReusedError();
            batchId = prev.id;
          } else {
            await record(tx, ctx, t, 'training.batch.create', 'training_batch', id, { programId });
          }
          return (await repo.getBatch(tx, t, batchId)) as unknown as TrainingBatchDto;
        });
      } catch (err) {
        if (isUniqueViolation(err) && pgConstraint(err) === 'training_batches_name_key')
          throw new BatchNameTakenError();
        throw err;
      }
    },

    async listBatches(
      ctx: RequestContext,
      programId: string,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      const rows = await db.withTenant(t, async (tx) => {
        const p = await repo.getProgram(tx, t, programId);
        if (!p) throw new ProgramNotFoundError();
        return repo.listBatches(tx, t, programId, page.limit, page.after ?? null);
      });
      return buildPage(rows as { id: string }[], page.limit);
    },

    async getBatch(ctx: RequestContext, id: string): Promise<TrainingBatchDto> {
      const t = need(ctx, 'training.read');
      const b = await db.withTenant(t, (tx) => repo.getBatch(tx, t, id));
      if (!b) throw new BatchNotFoundError();
      return b as unknown as TrainingBatchDto;
    },

    async updateBatch(
      ctx: RequestContext,
      id: string,
      patch: {
        name?: string | undefined;
        startDate?: string | undefined;
        status?: string | undefined;
      },
    ): Promise<TrainingBatchDto> {
      const t = need(ctx, 'training.manage');
      try {
        return await db.withTenant(t, async (tx) => {
          if (!(await repo.lockBatch(tx, t, id))) throw new BatchNotFoundError();
          const changed = await repo.updateBatch(tx, t, id, {
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.startDate !== undefined ? { startDate: patch.startDate } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
          });
          if (!changed) throw new BatchNotFoundError();
          await record(tx, ctx, t, 'training.batch.update', 'training_batch', id, {
            fields: Object.keys(patch),
          });
          return (await repo.getBatch(tx, t, id)) as unknown as TrainingBatchDto;
        });
      } catch (err) {
        if (isUniqueViolation(err) && pgConstraint(err) === 'training_batches_name_key')
          throw new BatchNameTakenError();
        throw err;
      }
    },

    /** Enrols learners in a batch and in EVERY offering of its program (one set-based call); refuses people who are not active. */
    async enrolLearners(ctx: RequestContext, batchId: string, membershipIds: string[]) {
      const t = need(ctx, 'training.manage');
      const ids = uniq(membershipIds);
      return db.withTenant(t, async (tx) => {
        const b = await repo.lockBatch(tx, t, batchId);
        if (!b) throw new BatchNotFoundError();
        if (b.status === 'closed') throw new BatchClosedError();
        const statuses = await repo.memberStatuses(tx, t, ids);
        const refused: { membershipId: string; reason: 'not_a_member' | 'not_active' }[] = [];
        const eligible: string[] = [];
        for (const id of ids) {
          const s = statuses.get(id);
          if (s === undefined) refused.push({ membershipId: id, reason: 'not_a_member' });
          else if (s !== 'active' && s !== 'pending')
            refused.push({ membershipId: id, reason: 'not_active' });
          else eligible.push(id);
        }
        const { added, restored } = await repo.addBatchLearners(
          tx,
          t,
          batchId,
          b.programId,
          eligible,
        );
        const created = await repo.applyProgram(tx, t, b.programId, eligible);
        await record(tx, ctx, t, 'training.batch.enrol', 'training_batch', batchId, {
          requested: ids.length,
          enrolled: added + restored,
          refused: refused.length,
        });
        return {
          enrolled: added + restored,
          alreadyEnrolled: eligible.length - added - restored,
          participationsCreated: created,
          refused,
        };
      });
    },

    async removeLearner(ctx: RequestContext, batchId: string, membershipId: string) {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.lockBatch(tx, t, batchId))) throw new BatchNotFoundError();
        const r = await repo.removeBatchLearner(tx, t, batchId, membershipId);
        if (!r) throw new BatchLearnerNotFoundError();
        await record(tx, ctx, t, 'training.batch.remove_learner', 'training_batch', batchId, {
          participationsClosed: r.participationsClosed,
        });
        return { participationsClosed: Number(r.participationsClosed) };
      });
    },

    async addTrainer(
      ctx: RequestContext,
      batchId: string,
      membershipId: string,
      participation: 'instructor' | 'assistant',
    ) {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        const b = await repo.lockBatch(tx, t, batchId);
        if (!b) throw new BatchNotFoundError();
        if (b.status === 'closed') throw new BatchClosedError();
        const st = (await repo.memberStatuses(tx, t, [membershipId])).get(membershipId);
        if (st !== 'active' && st !== 'pending')
          throw new InvalidProgramError([
            { path: 'membershipId', message: 'must be an active member of this college' },
          ]);
        await repo.upsertBatchTrainer(tx, t, batchId, b.programId, membershipId, participation);
        const created = await repo.applyProgram(tx, t, b.programId, [membershipId]);
        await record(tx, ctx, t, 'training.batch.add_trainer', 'training_batch', batchId, {
          participation,
        });
        return { participationsCreated: created };
      });
    },

    async removeTrainer(ctx: RequestContext, batchId: string, membershipId: string): Promise<void> {
      const t = need(ctx, 'training.manage');
      await db.withTenant(t, async (tx) => {
        if (!(await repo.lockBatch(tx, t, batchId))) throw new BatchNotFoundError();
        if (!(await repo.removeBatchTrainer(tx, t, batchId, membershipId)))
          throw new BatchLearnerNotFoundError();
        await record(tx, ctx, t, 'training.batch.remove_trainer', 'training_batch', batchId);
      });
    },

    async listTrainers(ctx: RequestContext, batchId: string) {
      const t = need(ctx, 'training.read');
      const items = await db.withTenant(t, async (tx) => {
        if (!(await repo.getBatch(tx, t, batchId))) throw new BatchNotFoundError();
        return repo.listBatchTrainers(tx, t, batchId);
      });
      return { items };
    },

    async listLearners(
      ctx: RequestContext,
      batchId: string,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      const rows = await db.withTenant(t, async (tx) => {
        if (!(await repo.getBatch(tx, t, batchId))) throw new BatchNotFoundError();
        return repo.listBatchLearners(tx, t, batchId, page.limit, page.after ?? null);
      });
      return buildPage(
        (rows as Row[]).map((r) => ({ ...r, id: r.membershipId as string })),
        page.limit,
      );
    },

    // ------------------------------------------------------------------ completion evaluation
    /** Evaluates one learner now and stores the snapshot (nothing new is written when the data has not changed). */
    async evaluate(ctx: RequestContext, programId: string, membershipId: string, now?: Date) {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        const r = await repo.evaluate(tx, t, programId, membershipId, now ?? clock());
        return evaluationOf(r);
      });
    },

    async latestEvaluation(ctx: RequestContext, programId: string, membershipId: string) {
      const t = need(ctx, 'training.read');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const rows = await repo.evaluations(tx, t, programId, membershipId, 1, null);
        const x = rows[0];
        if (!x) throw new EvaluationNotFoundError();
        return snapshotOf(x);
      });
    },

    async evaluations(
      ctx: RequestContext,
      programId: string,
      membershipId: string,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const rows = await repo.evaluations(
          tx,
          t,
          programId,
          membershipId,
          page.limit,
          page.after ?? null,
        );
        const built = buildPage(
          rows.map((x) => ({ ...snapshotOf(x), id: String(x.id) })),
          page.limit,
        );
        return {
          items: built.items.map(({ id: _id, ...rest }) => rest),
          nextCursor: built.nextCursor,
        };
      });
    },

    /** Queues the evaluation of every active learner of a batch (a job: a batch can have thousands of learners). Audited in the same transaction. */
    async requestBatchEvaluation(ctx: RequestContext, batchId: string) {
      const t = need(ctx, 'training.manage');
      return db.withTenant(t, async (tx) => {
        const b = await repo.getBatch(tx, t, batchId);
        if (!b) throw new BatchNotFoundError();
        await jobs.enqueue(tx, {
          queue: 'programs.evaluate_batch',
          tenantId: t,
          payload: { batchId },
          // a singleton key is held while its job row exists (days), so it carries a five-minute slot: a later request runs again
          singletonKey: `programs.evaluate_batch:${batchId}:${Math.floor(clock().getTime() / 300_000)}`,
        });
        await record(tx, ctx, t, 'batch.evaluate', 'training_batch', batchId);
        return { queued: true };
      });
    },

    /** The administrator's view of a batch: one row per active learner (keyset), filtered by `status`. Reads only. */
    async monitor(
      ctx: RequestContext,
      batchId: string,
      q: { limit?: number | undefined; after?: string | undefined; status?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getBatch(tx, t, batchId))) throw new BatchNotFoundError();
        const rows = await repo.monitor(tx, t, batchId, clock(), {
          status: q.status,
          after: page.after ?? null,
          limit: page.limit,
        });
        const built = buildPage(rows as { id: string }[], page.limit);
        return {
          items: built.items.map((x) => {
            const r = x as unknown as Row;
            return {
              membershipId: String(r.id),
              displayName: String(r.displayName),
              email: String(r.email),
              completedRequired: Number(r.completedRequired),
              totalRequired: Number(r.totalRequired),
              learningPercent: (r.learningPercent as number | null) ?? null,
              behind: r.behind === true,
              evaluation: r.evaluationId
                ? {
                    evaluationId: String(r.evaluationId),
                    evaluatedAt: new Date(String(r.evaluatedAt)).toISOString(),
                    eligible: r.eligible === true,
                    level: (r.level as string | null) ?? null,
                    percent: (r.percent as number | null) ?? null,
                  }
                : null,
              certificate: r.certificateId
                ? { id: String(r.certificateId), status: String(r.certificateStatus) }
                : null,
              notes: Number(r.notes),
            };
          }),
          nextCursor: built.nextCursor,
        };
      });
    },

    /** Counts for the batch: who is ready to certify, who is not eligible, who is behind, how many hold a certificate. */
    async batchSummary(ctx: RequestContext, batchId: string) {
      const t = need(ctx, 'training.read');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getBatch(tx, t, batchId))) throw new BatchNotFoundError();
        return repo.batchSummary(tx, t, batchId, clock());
      });
    },

    /** An intervention note about a learner. The audit row says THAT a note was made (kind, follow-up), never what it says. */
    async addIntervention(
      ctx: RequestContext,
      programId: string,
      membershipId: string,
      input: { kind: string; note: string; followUpOn?: string | undefined },
    ) {
      const t = need(ctx, 'training.manage');
      if (!ctx.userId) throw new ForbiddenError();
      const author = ctx.userId;
      const text = input.note.trim();
      if (text.length === 0) throw new BadRequestError('note_empty', 'The note is empty');
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const id = newId();
        const row = await repo.insertIntervention(tx, t, {
          id,
          programId,
          membershipId,
          authorUserId: author,
          kind: input.kind,
          note: text,
          followUpOn: input.followUpOn ?? null,
        });
        if (!row) throw new BatchLearnerNotFoundError();
        await record(tx, ctx, t, 'learner.intervention', 'training_program', programId, {
          membershipId,
          kind: input.kind,
          followUp: input.followUpOn !== undefined,
        });
        return { id, createdAt: new Date(String(row.createdAt)).toISOString() };
      });
    },

    async interventions(
      ctx: RequestContext,
      programId: string,
      membershipId: string,
      q: { limit?: number | undefined; after?: string | undefined },
    ) {
      const t = need(ctx, 'training.read');
      const page = normalizePage({ limit: q.limit, after: q.after });
      return db.withTenant(t, async (tx) => {
        if (!(await repo.getProgram(tx, t, programId))) throw new ProgramNotFoundError();
        const rows = await repo.interventions(
          tx,
          t,
          programId,
          membershipId,
          page.limit,
          page.after ?? null,
        );
        const built = buildPage(
          rows.map((x) => ({
            ...x,
            createdAt: new Date(String(x.createdAt)).toISOString(),
          })) as unknown as { id: string }[],
          page.limit,
        );
        return built;
      });
    },

    /** The job: walks the batch's learners in chunks, one transaction per chunk. Re-running writes only what changed. */
    async evaluateBatch(
      tenantId: string,
      batchId: string,
      opts: { signal?: AbortSignal; chunk?: number; now?: Date } = {},
    ): Promise<{ evaluated: number; changed: number }> {
      const chunk = opts.chunk ?? 200;
      const now = opts.now ?? clock();
      let after: string | null = null;
      let evaluated = 0;
      let changed = 0;
      for (;;) {
        if (opts.signal?.aborted) break;
        const done = await db.withTenant(tenantId, async (tx) => {
          const b = await repo.getBatch(tx, tenantId, batchId);
          if (!b) return null;
          const ids = await repo.batchLearnerIds(tx, tenantId, batchId, after, chunk);
          const pid = String((b as Row).programId);
          for (const m of ids) {
            const r = await repo.evaluate(tx, tenantId, pid, m, now);
            evaluated++;
            if (r.result === 'ok' && r.unchanged !== true) changed++;
          }
          return ids;
        });
        if (!done || done.length < chunk) break;
        after = done[done.length - 1] ?? null;
      }
      return { evaluated, changed };
    },
  };
}
export type ProgramsService = ReturnType<typeof createProgramsService>;
