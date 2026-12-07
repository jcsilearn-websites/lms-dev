import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../../core/context';
import { ForbiddenError, NotFoundError } from '../../../core/errors';
import { createPagesService, type PagesDeps } from '../pages.service';

const ctx = {} as RequestContext;

function setup(item: Record<string, unknown>, over: Partial<PagesDeps> = {}) {
  const deps: PagesDeps = {
    content: {
      getItem: vi.fn(async () => item),
      playback: vi.fn(async () => ({ url: 'u' })),
    },
    progress: { mine: vi.fn(async () => 'mine') },
    assignments: { me: vi.fn(async () => 'assignment') },
    assessments: { me: vi.fn(async () => 'assessment') },
    ...over,
  };
  return { deps, page: () => createPagesService(deps).itemPage(ctx, 'o', 'i') };
}

describe('the item page in one answer', () => {
  it.each([
    ['assignment', 'assignment'],
    ['assessment', 'assessment'],
    ['video', 'playback'],
  ])('adds only the part of a %s item', async (kind, key) => {
    const r = await setup({ kind, locked: false }).page();
    const given = (['assignment', 'assessment', 'playback'] as const).filter((k) => r[k]);
    expect(given).toEqual([key]);
    expect(r.progress).toBe('mine');
  });

  it('asks nothing of a locked item', async () => {
    const { deps, page } = setup({ kind: 'video', locked: true });
    expect((await page()).playback).toBeUndefined();
    expect(deps.content.playback).not.toHaveBeenCalled();
  });

  it('leaves out a refused part, and fails when the server does', async () => {
    const refused = setup(
      { kind: 'assignment' },
      { assignments: { me: async () => Promise.reject(new ForbiddenError()) } },
    );
    expect((await refused.page()).assignment).toBeUndefined();
    const broken = setup(
      { kind: 'assignment' },
      { assignments: { me: async () => Promise.reject(new Error('down')) } },
    );
    await expect(broken.page()).rejects.toThrow('down');
  });

  it('has no page when the item has none', async () => {
    const { deps, page } = setup(
      {},
      {
        content: {
          getItem: async () => Promise.reject(new NotFoundError('item_not_found', 'No such item')),
          playback: vi.fn(),
        },
      },
    );
    await expect(page()).rejects.toBeInstanceOf(NotFoundError);
    expect(deps.progress.mine).not.toHaveBeenCalled();
  });
});
