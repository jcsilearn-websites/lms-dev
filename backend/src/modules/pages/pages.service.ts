import type { RequestContext } from '../../core/context';
import { AppError } from '../../core/errors';

// A page that needed three requests in a row (item, then the view's data) asks once. NOTHING is decided here: every part comes from the
// public method that already serves its own endpoint, so each one applies its own access rules.

type Row = Record<string, unknown>;
type Playback = Row & {
  cookie?: { name: string; value: string; path: string; maxAgeSeconds: number } | undefined;
};

export interface PagesDeps {
  content: {
    getItem(ctx: RequestContext, offeringId: string, itemId: string): Promise<Row>;
    playback(
      ctx: RequestContext,
      offeringId: string,
      itemId: string,
      origin?: string,
    ): Promise<Playback>;
  };
  progress: { mine(ctx: RequestContext, offeringId: string): Promise<unknown> };
  assignments: { me(ctx: RequestContext, offeringId: string, itemId: string): Promise<unknown> };
  assessments: { me(ctx: RequestContext, offeringId: string, itemId: string): Promise<unknown> };
}

/** A refusal (not a learner, video not ready, ...) leaves the part out; a failure of the server is a failure of the page. */
async function part<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof AppError && err.statusCode < 500) return undefined;
    throw err;
  }
}

export function createPagesService(deps: PagesDeps) {
  const { content, progress, assignments, assessments } = deps;
  return {
    async itemPage(ctx: RequestContext, offeringId: string, itemId: string, origin?: string) {
      // first, and alone: it decides whether there is a page at all (404 / 403)
      const item = await content.getItem(ctx, offeringId, itemId);
      const open = item.locked !== true;
      const [mine, assignment, assessment, playback] = await Promise.all([
        progress.mine(ctx, offeringId),
        open && item.kind === 'assignment'
          ? part(assignments.me(ctx, offeringId, itemId))
          : undefined,
        open && item.kind === 'assessment'
          ? part(assessments.me(ctx, offeringId, itemId))
          : undefined,
        open && item.kind === 'video'
          ? part(content.playback(ctx, offeringId, itemId, origin))
          : undefined,
      ]);
      return { item, progress: mine, assignment, assessment, playback };
    },
  };
}
export type PagesService = ReturnType<typeof createPagesService>;
