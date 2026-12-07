import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, TENANT, USER, unique } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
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
  ProgramNotFoundError,
  RequestKeyReusedError,
  StageNotFoundError,
} from '../programs.errors';
import type { ProgramsRepository } from '../programs.repository';
import { createProgramsService } from '../programs.service';

const NOW = new Date('2027-01-01T00:02:00.000Z');
const PROGRAM = newId();
const STAGE = newId();
const BATCH = newId();
const openBatch = { id: BATCH, programId: PROGRAM, status: 'running' };
const yes = () => vi.fn(async () => true);
const throwing = (err: Error) =>
  vi.fn(async () => {
    throw err;
  });

function make(repo: Record<string, unknown>) {
  const audit = fakeAudit();
  const db = fakeDb();
  const jobs = { enqueue: vi.fn(async () => undefined) };
  const service = createProgramsService({
    db,
    programsRepo: repo as unknown as ProgramsRepository,
    auditService: audit,
    jobsService: jobs as never,
    clock: () => NOW,
  });
  return { service, audit, db, jobs };
}
const create = { requestKey: newId(), code: 'C', title: ' T ' };
const newBatch = { requestKey: newId(), name: 'n', startDate: '2027-01-01' };

describe('who may call', () => {
  it('a member can neither read nor manage, and no database call is made', async () => {
    const { service, db } = make({});
    await expect(service.listPrograms(member(), {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.createProgram(member(), create)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.enrolLearners(member(), BATCH, [])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.evaluate(member(), PROGRAM, newId())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(service.getBatch(ctx({ tenantId: null }), BATCH)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(db.withTenant).not.toHaveBeenCalled();
  });
});

describe('request keys and unique names', () => {
  it('a repeat by the same person returns the stored program without a second audit row', async () => {
    const { service, audit } = make({
      insertProgram: vi.fn(async () => false),
      programByRequestKey: vi.fn(async () => ({ id: PROGRAM, createdBy: USER })),
      getProgram: vi.fn(async () => ({ id: PROGRAM })),
    });
    await expect(service.createProgram(ctx(), create)).resolves.toEqual({ id: PROGRAM });
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it('the same key from someone else, or for another program, is refused', async () => {
    const other = make({
      insertProgram: vi.fn(async () => false),
      programByRequestKey: vi.fn(async () => ({ id: PROGRAM, createdBy: newId() })),
    });
    await expect(other.service.createProgram(ctx(), create)).rejects.toBeInstanceOf(
      RequestKeyReusedError,
    );
    const batch = make({
      lockProgram: yes(),
      insertBatch: vi.fn(async () => false),
      batchByRequestKey: vi.fn(async () => ({ id: BATCH, createdBy: USER, programId: newId() })),
    });
    await expect(batch.service.createBatch(ctx(), PROGRAM, newBatch)).rejects.toBeInstanceOf(
      RequestKeyReusedError,
    );
  });

  it('maps the unique keys, and lets any other error through', async () => {
    const code = make({ insertProgram: throwing(unique('training_programs_code_key')) });
    await expect(code.service.createProgram(ctx(), create)).rejects.toBeInstanceOf(
      ProgramCodeTakenError,
    );
    const name = make({
      lockProgram: yes(),
      insertBatch: throwing(unique('training_batches_name_key')),
      lockBatch: vi.fn(async () => openBatch),
      updateBatch: throwing(unique('training_batches_name_key')),
    });
    await expect(name.service.createBatch(ctx(), PROGRAM, newBatch)).rejects.toBeInstanceOf(
      BatchNameTakenError,
    );
    await expect(name.service.updateBatch(ctx(), BATCH, { name: 'n' })).rejects.toBeInstanceOf(
      BatchNameTakenError,
    );
    const other = make({ insertProgram: throwing(new Error('boom')) });
    await expect(other.service.createProgram(ctx(), create)).rejects.toThrow('boom');
  });
});

describe('program rules', () => {
  const same = [
    { name: 'a', minPercent: 50 },
    { name: 'b', minPercent: 50 },
  ];
  const twins = [
    { name: 'a', minPercent: 10 },
    { name: 'A', minPercent: 20 },
  ];
  it.each([[same], [twins]])(
    'refuses levels that do not increase or share a name: %j',
    async (levelThresholds) => {
      const updateProgram = vi.fn();
      const { service } = make({ lockProgram: yes(), updateProgram });
      await expect(
        service.updateProgram(ctx(), PROGRAM, { levelThresholds }),
      ).rejects.toBeInstanceOf(InvalidProgramError);
      expect(updateProgram).not.toHaveBeenCalled();
    },
  );

  it('refuses completion items that are not of the program, naming each field', async () => {
    const { service } = make({ lockProgram: yes(), countItemsInProgram: vi.fn(async () => 0) });
    const err = await service
      .updateProgram(ctx(), PROGRAM, {
        completionRules: { mandatoryItemIds: [newId()], practicalItemIds: [newId()] },
        finalItemId: newId(),
      })
      .catch((e) => e);
    expect(err.details.map((d: { path: string }) => d.path)).toEqual([
      'completionRules.mandatoryItemIds',
      'completionRules.practicalItemIds',
      'finalItemId',
    ]);
  });

  it('refuses a duplicate or inactive skill', async () => {
    const skill = { skillId: newId(), levels: [] };
    const { service } = make({ lockProgram: yes(), countSkills: vi.fn(async () => 0) });
    await expect(service.setProgramSkills(ctx(), PROGRAM, [skill, skill])).rejects.toBeInstanceOf(
      InvalidProgramError,
    );
    await expect(service.setProgramSkills(ctx(), PROGRAM, [skill])).rejects.toBeInstanceOf(
      InvalidProgramError,
    );
  });

  it('is 404 for an unknown program, stage or batch', async () => {
    const { service } = make({
      lockProgram: vi.fn(async (_tx: unknown, _t: string, id: string) => id === PROGRAM),
      stageExists: vi.fn(async () => false),
      lockBatch: vi.fn(async () => null),
      getBatch: vi.fn(async () => null),
      getProgram: vi.fn(async () => null),
    });
    await expect(service.updateProgram(ctx(), newId(), {})).rejects.toBeInstanceOf(
      ProgramNotFoundError,
    );
    await expect(service.updateStage(ctx(), PROGRAM, STAGE, {})).rejects.toBeInstanceOf(
      StageNotFoundError,
    );
    await expect(service.deleteStage(ctx(), PROGRAM, STAGE)).rejects.toBeInstanceOf(
      StageNotFoundError,
    );
    await expect(service.enrolLearners(ctx(), BATCH, [])).rejects.toBeInstanceOf(
      BatchNotFoundError,
    );
    await expect(service.getBatch(ctx(), BATCH)).rejects.toBeInstanceOf(BatchNotFoundError);
    await expect(service.batchSummary(ctx(), BATCH)).rejects.toBeInstanceOf(BatchNotFoundError);
    await expect(service.getProgram(ctx(), PROGRAM)).rejects.toBeInstanceOf(ProgramNotFoundError);
  });
});

describe('stages', () => {
  it('refuses an offering that belongs to another stage, before enrolling anyone', async () => {
    const applyProgram = vi.fn();
    const { service, audit } = make({
      lockProgram: yes(),
      stageExists: yes(),
      countOfferings: vi.fn(async () => 1),
      replaceStageOfferings: vi.fn(async () => 1),
      applyProgram,
    });
    await expect(
      service.setStageOfferings(ctx(), PROGRAM, STAGE, [newId()]),
    ).rejects.toBeInstanceOf(InvalidProgramError);
    expect(applyProgram).not.toHaveBeenCalled();
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it('keeps a stage while batches exist, and wants every stage listed once to reorder', async () => {
    const [a, b] = [newId(), newId()];
    const deleteStage = vi.fn();
    const reorderStages = vi.fn();
    const { service } = make({
      lockProgram: yes(),
      stageExists: yes(),
      batchCount: vi.fn(async () => 1),
      stageIds: vi.fn(async () => [a, b]),
      deleteStage,
      reorderStages,
    });
    await expect(service.deleteStage(ctx(), PROGRAM, a)).rejects.toBeInstanceOf(
      ProgramHasBatchesError,
    );
    for (const ids of [[a], [a, a], [a, newId()]])
      await expect(service.reorderStages(ctx(), PROGRAM, ids)).rejects.toBeInstanceOf(
        InvalidProgramError,
      );
    expect(deleteStage).not.toHaveBeenCalled();
    expect(reorderStages).not.toHaveBeenCalled();
  });
});

describe('enrolment', () => {
  it('enrols only active and pending members, once each, and says why others were refused', async () => {
    const [active, pending, suspended, stranger] = [newId(), newId(), newId(), newId()];
    const statuses = new Map([
      [active, 'active'],
      [pending, 'pending'],
      [suspended, 'suspended'],
    ]);
    const applyProgram = vi.fn(async () => 3);
    const { service } = make({
      lockBatch: vi.fn(async () => openBatch),
      memberStatuses: vi.fn(async () => statuses),
      addBatchLearners: vi.fn(async () => ({ added: 1, restored: 0 })),
      applyProgram,
    });
    await expect(
      service.enrolLearners(ctx(), BATCH, [active, active, pending, suspended, stranger]),
    ).resolves.toEqual({
      enrolled: 1,
      alreadyEnrolled: 1,
      participationsCreated: 3,
      refused: [
        { membershipId: suspended, reason: 'not_active' },
        { membershipId: stranger, reason: 'not_a_member' },
      ],
    });
    expect(applyProgram).toHaveBeenCalledWith(expect.anything(), TENANT, PROGRAM, [
      active,
      pending,
    ]);
  });

  it('a closed batch takes nobody; a suspended trainer is refused', async () => {
    const closed = make({ lockBatch: vi.fn(async () => ({ ...openBatch, status: 'closed' })) });
    await expect(closed.service.enrolLearners(ctx(), BATCH, [])).rejects.toBeInstanceOf(
      BatchClosedError,
    );
    await expect(
      closed.service.addTrainer(ctx(), BATCH, newId(), 'instructor'),
    ).rejects.toBeInstanceOf(BatchClosedError);
    const m = newId();
    const susp = make({
      lockBatch: vi.fn(async () => openBatch),
      memberStatuses: vi.fn(async () => new Map([[m, 'suspended']])),
    });
    await expect(susp.service.addTrainer(ctx(), BATCH, m, 'assistant')).rejects.toBeInstanceOf(
      InvalidProgramError,
    );
  });

  it('removing someone who is not in the batch is 404 and is not audited', async () => {
    const { service, audit } = make({
      lockBatch: vi.fn(async () => openBatch),
      removeBatchLearner: vi.fn(async () => null),
      removeBatchTrainer: vi.fn(async () => false),
    });
    await expect(service.removeLearner(ctx(), BATCH, newId())).rejects.toBeInstanceOf(
      BatchLearnerNotFoundError,
    );
    await expect(service.removeTrainer(ctx(), BATCH, newId())).rejects.toBeInstanceOf(
      BatchLearnerNotFoundError,
    );
    expect(audit.recordIn).not.toHaveBeenCalled();
  });
});

describe('evaluation and notes', () => {
  it.each([
    ['program_not_found', ProgramNotFoundError],
    ['not_enrolled', LearnerNotEnrolledError],
    ['not_active', LearnerNotActiveError],
  ])('maps the evaluator answer %s', async (result, error) => {
    const { service } = make({ evaluate: vi.fn(async () => ({ result })) });
    await expect(service.evaluate(ctx(), PROGRAM, newId())).rejects.toBeInstanceOf(error);
  });

  it('is 404 when a learner was never evaluated', async () => {
    const { service } = make({
      getProgram: vi.fn(async () => ({ id: PROGRAM })),
      evaluations: vi.fn(async () => []),
    });
    await expect(service.latestEvaluation(ctx(), PROGRAM, newId())).rejects.toBeInstanceOf(
      EvaluationNotFoundError,
    );
  });

  it('queues a batch evaluation once per five-minute slot, with its audit row', async () => {
    const { service, jobs, audit } = make({ getBatch: vi.fn(async () => openBatch) });
    await expect(service.requestBatchEvaluation(ctx(), BATCH)).resolves.toEqual({ queued: true });
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: TENANT,
        singletonKey: `programs.evaluate_batch:${BATCH}:${Math.floor(NOW.getTime() / 300_000)}`,
      }),
    );
    expect(audit.recordIn).toHaveBeenCalledTimes(1);
  });

  it('the batch job walks every chunk, counts changes and stops on abort', async () => {
    const pages = [['m1', 'm2'], ['m3']];
    const batchLearnerIds = vi.fn(async () => pages.shift() ?? []);
    const { service } = make({
      getBatch: vi.fn(async () => openBatch),
      batchLearnerIds,
      evaluate: vi.fn(async (_tx: unknown, _t: string, _p: string, m: string) => ({
        result: 'ok',
        unchanged: m === 'm2',
      })),
    });
    await expect(service.evaluateBatch(TENANT, BATCH, { chunk: 2 })).resolves.toEqual({
      evaluated: 3,
      changed: 2,
    });
    expect(batchLearnerIds).toHaveBeenLastCalledWith(expect.anything(), TENANT, BATCH, 'm2', 2);
    const aborted = new AbortController();
    aborted.abort();
    await expect(service.evaluateBatch(TENANT, BATCH, { signal: aborted.signal })).resolves.toEqual(
      { evaluated: 0, changed: 0 },
    );
  });

  it('a note keeps its text out of the audit row; an empty one and a non-learner are refused', async () => {
    const getProgram = vi.fn(async () => ({ id: PROGRAM }));
    const { service, audit } = make({
      getProgram,
      insertIntervention: vi.fn(async () => ({ createdAt: NOW.toISOString() })),
    });
    const note = (s: typeof service, text: string) =>
      s.addIntervention(ctx(), PROGRAM, newId(), { kind: 'call', note: text });
    await expect(note(service, '   ')).rejects.toMatchObject({ code: 'note_empty' });
    await note(service, 'secret words');
    expect(JSON.stringify(audit.recordIn.mock.calls[0]?.[2])).not.toContain('secret words');
    const none = make({ getProgram, insertIntervention: vi.fn(async () => null) });
    await expect(note(none.service, 'x')).rejects.toBeInstanceOf(BatchLearnerNotFoundError);
  });
});
