import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/fakes';
import { ctx, fakeAudit, member, USER } from '../../../../test/unit-ctx';
import { ForbiddenError } from '../../../core/errors';
import { newId } from '../../../core/uuid';
import { NotAPlacementItemError, PlacementProgramNotFoundError } from '../recommendations.errors';
import type { RecommendationsRepository } from '../recommendations.repository';
import { createRecommendationsService } from '../recommendations.service';

const NOW = new Date('2027-02-03T04:05:06.000Z');
const PROGRAM = newId();

function make(repo: Record<string, unknown>) {
  const audit = fakeAudit();
  const service = createRecommendationsService({
    db: fakeDb(),
    recommendationsRepo: repo as unknown as RecommendationsRepository,
    auditService: audit,
    clock: () => NOW,
  });
  return { service, audit };
}

const doc = {
  gaps: [],
  items: [
    {
      itemId: 'i',
      offeringId: 'o',
      title: 'T',
      kind: 'text',
      skillId: 's',
      skillName: 'Talking',
      locked: true,
    },
  ],
  programs: [],
};

describe('recommendations service', () => {
  it('words the reason, and computes again only when the numbers behind it changed', async () => {
    let stamp = 'a';
    const compute = vi.fn(async () => doc);
    const { service } = make({
      header: async (_tx: unknown, _t: string, userId: string) => ({
        membershipId: userId,
        stamp,
        asOf: null,
      }),
      compute,
    });
    const first = await service.mine(member(), PROGRAM);
    expect(first.items[0]?.reason).toBe(
      'Weak in Talking: this item trains Talking. It opens after earlier work is done.',
    );
    await service.mine(member(), PROGRAM);
    expect(compute).toHaveBeenCalledTimes(1);
    // another person never gets this answer
    await service.mine(ctx({ userId: newId(), role: 'member' }), PROGRAM);
    expect(compute).toHaveBeenCalledTimes(2);
    stamp = 'b';
    await service.mine(ctx({ userId: USER, role: 'member' }), PROGRAM);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('answers someone who is not enrolled like a program that does not exist', async () => {
    const compute = vi.fn();
    const { service } = make({ header: async () => null, compute });
    await expect(service.mine(member(), PROGRAM)).rejects.toBeInstanceOf(
      PlacementProgramNotFoundError,
    );
    expect(compute).not.toHaveBeenCalled();
  });

  it('keeps the placement test and the rules to administrators, and audits only what happened', async () => {
    const { service, audit } = make({
      programExists: async () => true,
      setPlacement: async () => false,
    });
    await expect(service.setPlacement(member(), PROGRAM, newId())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(service.getSettings(member())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.setPlacement(ctx(), PROGRAM, newId())).rejects.toBeInstanceOf(
      NotAPlacementItemError,
    );
    expect(audit.recordIn).not.toHaveBeenCalled();
  });
});
