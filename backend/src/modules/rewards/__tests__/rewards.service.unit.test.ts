import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, platformCtx, TENANT, unique } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import { BadgeKeyTakenError, BoardNotFoundError, NotAMemberError } from '../rewards.errors';
import type { RewardsRepository } from '../rewards.repository';
import { createRewardsService } from '../rewards.service';

const NOW = new Date('2027-02-03T04:05:06.000Z');
const BOARD = newId();
const ME = newId();
const header = (over: Record<string, unknown> = {}) => ({
  exists: true,
  enrolled: true,
  membershipId: ME,
  myName: 'Me',
  version: 1,
  refreshedAt: NOW.toISOString(),
  current: true,
  me: { rank: 1, xp: 30 },
  gone: [] as string[],
  ...over,
});
const rows = [
  { membershipId: ME, rank: 1, xp: 30, displayName: null },
  { membershipId: newId(), rank: 2, xp: 10, displayName: null },
];

function make(repo: Record<string, unknown>, clock: () => Date = () => NOW) {
  const lines: Record<string, unknown>[] = [];
  const write = (o: object) => void lines.push(o as Record<string, unknown>);
  const audit = fakeAudit();
  const service = createRewardsService({
    db: fakeDb(),
    rewardsRepo: repo as unknown as RewardsRepository,
    auditService: audit,
    config: { cacheTtlMs: 30_000 },
    log: { info: write, error: write },
    clock,
  });
  return { service, audit, lines };
}

describe('rewards service', () => {
  it('serves the head of a board from the cache only while its version holds and for a short time', async () => {
    let version = 1;
    let now = NOW.getTime();
    const boardRows = vi.fn(async () => rows);
    const { service } = make(
      { boardHeader: vi.fn(async () => header({ version })), boardRows },
      () => new Date(now),
    );
    const read = () => service.board(member(), 'batch', BOARD, {});
    const first = await read();
    expect(first.items.map((i) => [i.rank, i.displayName, i.isMe])).toEqual([
      [1, 'Me', true],
      [2, null, false],
    ]);
    await read();
    expect(boardRows).toHaveBeenCalledTimes(1);
    version = 2; // a refresh or a changed name choice
    await read();
    expect(boardRows).toHaveBeenCalledTimes(2);
    now += 30_001;
    await read();
    expect(boardRows).toHaveBeenCalledTimes(3);
  });

  it('leaves out of the cached head a person who is no longer a member', async () => {
    let gone: string[] = [];
    const boardRows = vi.fn(async () => rows);
    const { service } = make({ boardHeader: async () => header({ gone }), boardRows });
    const ranks = async () =>
      (await service.board(member(), 'batch', BOARD, {})).items.map((i) => i.rank);
    expect(await ranks()).toEqual([1, 2]);
    gone = [rows[1]?.membershipId as string];
    expect(await ranks()).toEqual([1]);
    expect(boardRows).toHaveBeenCalledTimes(1); // the cache still holds, the filter is applied to it
  });

  it('hides a board from someone who is neither enrolled nor staff, like one that does not exist', async () => {
    const boardRows = vi.fn(async () => rows);
    const outsider = make({ boardHeader: async () => header({ enrolled: false }), boardRows });
    await expect(outsider.service.board(member(), 'batch', BOARD, {})).rejects.toBeInstanceOf(
      BoardNotFoundError,
    );
    const missing = make({ boardHeader: async () => header({ exists: false }), boardRows });
    await expect(missing.service.board(ctx(), 'batch', BOARD, {})).rejects.toBeInstanceOf(
      BoardNotFoundError,
    );
    expect(boardRows).not.toHaveBeenCalled();
  });

  it('keeps college rules and badges to administrators of a college', async () => {
    const { service } = make({});
    for (const who of [member(), platformCtx()]) {
      await expect(service.getSettings(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(service.listBadges(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(service.updateSettings(who, {})).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('names a taken badge key, and refuses a name choice of someone who is no member', async () => {
    const { service, audit } = make({
      insertBadge: async () => {
        throw unique('badges_key_key');
      },
      setPreference: async () => null,
    });
    await expect(
      service.createBadge(ctx(), { key: 'k', name: 'n', metric: 'total_xp', threshold: 1 }),
    ).rejects.toBeInstanceOf(BadgeKeyTakenError);
    await expect(service.setPreference(member(), true)).rejects.toBeInstanceOf(NotAMemberError);
    expect(audit.recordIn).not.toHaveBeenCalled();
  });

  it('awards in batches until nothing is due, and logs counts without any learner', async () => {
    const awardRun = vi
      .fn()
      .mockResolvedValueOnce({ learners: 200, awards: 210, due: 3 })
      .mockResolvedValueOnce({ learners: 3, awards: 3, due: 0 });
    const { service, lines } = make({ awardTenants: async () => [TENANT], awardRun });
    expect(await service.award()).toEqual({ tenants: 1, learners: 203, awards: 213, remaining: 0 });
    expect(awardRun).toHaveBeenCalledTimes(2);
    expect(lines.map((l) => l.phase)).toEqual(['start', 'finish']);
    expect(Object.keys(lines[1] ?? {}).sort()).toEqual(
      ['awards', 'durationMs', 'learners', 'op', 'phase', 'remaining', 'tenantId'].sort(),
    );
  });

  it('logs a failed board rebuild without the error text and passes the error on', async () => {
    const { service, lines } = make({
      boardTenants: async () => [TENANT],
      boardRun: async () => {
        throw new Error('row of learner@example.test broke');
      },
    });
    await expect(service.refreshBoards()).rejects.toThrow('broke');
    expect(lines.map((l) => l.phase)).toEqual(['start', 'fail']);
    expect(JSON.stringify(lines)).not.toContain('example.test');
  });
});
