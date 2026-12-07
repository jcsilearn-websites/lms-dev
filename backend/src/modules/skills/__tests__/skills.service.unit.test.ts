import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, TENANT, unique } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import { BatchNotFoundError, ProgramNotFoundError } from '../../programs';
import {
  InvalidSkillTagsError,
  SkillKeyTakenError,
  SkillNotFoundError,
  SkillTargetNotFoundError,
} from '../skills.errors';
import type { SkillsRepository } from '../skills.repository';
import { createSkillsService } from '../skills.service';

function make(repo: Record<string, unknown>, now = new Date('2027-01-01T00:00:00Z')) {
  const audit = fakeAudit();
  const db = fakeDb();
  const service = createSkillsService({
    db,
    skillsRepo: repo as unknown as SkillsRepository,
    auditService: audit,
    config: { rollupBatch: 5 },
    clock: () => now,
  });
  return { service, audit, db };
}
const SKILL = newId();

describe('skills service', () => {
  it('is closed to a member: no read, no write, no database call', async () => {
    const { service, db } = make({});
    await expect(service.list(member(), {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.create(member(), { key: 'k', name: 'n' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      service.setTags(member(), { targetKind: 'question', targetId: newId(), tags: [] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(db.withTenant).not.toHaveBeenCalled();
  });

  it('trims what it stores and turns the unique key into skill_key_taken', async () => {
    const insert = vi.fn();
    const good = make({ insert, get: vi.fn(async () => ({ id: 's' })) });
    await good.service.create(ctx(), { key: 'k', name: '  Name  ', description: '  d ' });
    expect(insert.mock.calls[0]?.[2]).toMatchObject({ name: 'Name', description: 'd' });
    expect(good.audit.recordIn).toHaveBeenCalledTimes(1);
    const failing = (constraint: string) =>
      make({
        insert: vi.fn(async () => {
          throw unique(constraint);
        }),
      }).service.create(ctx(), { key: 'k', name: 'n' });
    await expect(failing('skills_key_key')).rejects.toBeInstanceOf(SkillKeyTakenError);
    await expect(failing('some_other_key')).rejects.toThrow('duplicate');
  });

  it('a patch of a missing skill is 404 and writes no audit row', async () => {
    const { service, audit } = make({ patch: vi.fn(async () => false) });
    await expect(service.patch(ctx(), SKILL, { name: 'x' })).rejects.toBeInstanceOf(
      SkillNotFoundError,
    );
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it.each([
    ['rubric_criterion', undefined],
    ['question', 'c1'],
  ])('refuses a criterion key that does not fit the kind %s', async (targetKind, criterionKey) => {
    const { service, db } = make({});
    await expect(
      service.setTags(ctx(), { targetKind, targetId: newId(), criterionKey, tags: [] }),
    ).rejects.toBeInstanceOf(InvalidSkillTagsError);
    expect(db.withTenant).not.toHaveBeenCalled();
  });

  it('refuses a duplicate skill, an unknown target and an inactive skill, replacing nothing', async () => {
    const target = { targetKind: 'question', targetId: newId() };
    const replaceTags = vi.fn();
    const tag = { skillId: SKILL, weight: 1 };
    const dup = make({ replaceTags });
    await expect(
      dup.service.setTags(ctx(), { ...target, tags: [tag, { ...tag, weight: 2 }] }),
    ).rejects.toBeInstanceOf(InvalidSkillTagsError);
    const gone = make({ targetExists: vi.fn(async () => false), replaceTags });
    await expect(gone.service.setTags(ctx(), { ...target, tags: [] })).rejects.toBeInstanceOf(
      SkillTargetNotFoundError,
    );
    const inactive = make({
      targetExists: vi.fn(async () => true),
      countActive: vi.fn(async () => 0),
      replaceTags,
    });
    await expect(
      inactive.service.setTags(ctx(), { ...target, tags: [tag] }),
    ).rejects.toBeInstanceOf(InvalidSkillTagsError);
    expect(replaceTags).not.toHaveBeenCalled();
  });

  it('reports 404 for an unknown program or batch', async () => {
    const { service } = make({
      programExists: vi.fn(async () => false),
      batchExists: vi.fn(async () => false),
    });
    await expect(service.learnerSkills(ctx(), newId(), newId())).rejects.toBeInstanceOf(
      ProgramNotFoundError,
    );
    await expect(service.batchSkills(ctx(), newId())).rejects.toBeInstanceOf(BatchNotFoundError);
    await expect(service.weakSkills(ctx(), newId(), {})).rejects.toBeInstanceOf(BatchNotFoundError);
  });

  it('keeps exact scores as text and a missing percentage as null, never zero', async () => {
    const stored = {
      skill_id: SKILL,
      key: 'k',
      name: 'n',
      num: '0',
      den: '0',
      evidence: 0,
      percent: null,
      level: null,
      min_percent: '50',
      below: false,
    };
    const { service } = make({
      programExists: vi.fn(async () => true),
      asOf: vi.fn(async () => null),
      learnerSkills: vi.fn(async () => [stored]),
    });
    const r = await service.learnerSkills(ctx(), newId(), newId());
    expect(r.skills[0]).toMatchObject({ num: '0', den: '0', percent: null, minPercent: 50 });
  });

  it('refreshes each college until nothing is left, counts what the cap leaves, stops on abort', async () => {
    const left = [3, 0, 7, 7];
    const rollupRun = vi.fn(async () => left.shift() ?? 0);
    const now = new Date('2027-03-01T10:00:00Z');
    const { service } = make({ rollupTenants: vi.fn(async () => [TENANT, 'b']), rollupRun }, now);
    await expect(service.refreshRollups({ maxBatches: 2 })).resolves.toEqual({
      tenants: 2,
      batches: 4,
      remaining: 7,
    });
    expect(rollupRun).toHaveBeenCalledWith(expect.anything(), TENANT, now, 5);
    const aborted = new AbortController();
    aborted.abort();
    rollupRun.mockClear();
    await expect(service.refreshRollups({ signal: aborted.signal })).resolves.toMatchObject({
      batches: 0,
    });
    expect(rollupRun).not.toHaveBeenCalled();
  });
});
