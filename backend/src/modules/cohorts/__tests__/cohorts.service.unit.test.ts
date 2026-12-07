import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, member, TENANT } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import { CohortBatchNotFoundError, CohortProgramNotFoundError } from '../cohorts.errors';
import type { CohortDoc, CohortsRepository } from '../cohorts.repository';
import { createCohortsService, shape } from '../cohorts.service';

const PROGRAM = newId();
const doc = (learners: number): CohortDoc =>
  ({
    programId: PROGRAM,
    allowed: true,
    stats: {
      asOf: '2027-02-03T04:05:06.000Z',
      learners,
      completed: 1,
      averageDaysToComplete: null,
      certificates: 1,
      xpTotal: 10,
      xpWeek: 10,
      activeThisWeek: 1,
      onStreak: 1,
    },
    items: [{ itemId: 'i', title: 'T', completed: 1 }],
    skills: [{ skillId: 's' }],
  }) as unknown as CohortDoc;

function make(repo: Record<string, unknown>) {
  const lines: Record<string, unknown>[] = [];
  const write = (o: object) => void lines.push(o as Record<string, unknown>);
  const service = createCohortsService({
    db: fakeDb(),
    cohortsRepo: repo as unknown as CohortsRepository,
    log: { info: write, error: write },
  });
  return { service, lines };
}

describe('cohorts service', () => {
  it('gives only the head count below five learners', () => {
    expect(shape(PROGRAM, null, doc(4))).toMatchObject({
      learners: 4,
      suppressed: true,
      summary: null,
      items: [],
      skills: [],
    });
    const five = shape(PROGRAM, null, doc(5));
    expect(five).toMatchObject({ suppressed: false, summary: { completionRate: 20 } });
    expect(five.items).toHaveLength(1);
  });

  it('keeps program numbers to the college staff, and hides a batch that is not yours', async () => {
    const read = vi.fn(async () => ({ ...doc(9), allowed: false }));
    const { service } = make({ read });
    await expect(service.program(member(), PROGRAM)).rejects.toBeInstanceOf(ForbiddenError);
    expect(read).not.toHaveBeenCalled();
    await expect(service.batch(member(), newId())).rejects.toBeInstanceOf(CohortBatchNotFoundError);
    const gone = make({ read: async () => null });
    await expect(gone.service.program(ctx(), PROGRAM)).rejects.toBeInstanceOf(
      CohortProgramNotFoundError,
    );
  });

  it('writes a log line only when there was something to rebuild', async () => {
    const idle = make({
      tenants: async () => [TENANT],
      run: async () => ({ scopes: 0, remaining: 0 }),
    });
    await idle.service.refresh();
    expect(idle.lines).toEqual([]);
    const busy = make({
      tenants: async () => [TENANT],
      run: async () => ({ scopes: 3, remaining: 0 }),
    });
    expect(await busy.service.refresh()).toEqual({ tenants: 1, scopes: 3, remaining: 0 });
    expect(busy.lines.map((l) => l.phase)).toEqual(['start', 'finish']);
  });
});
