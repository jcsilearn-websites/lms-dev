import type {
  BadgeDto,
  BoardPage,
  MyBoards,
  MyRewards,
  RewardSettings,
  UpdateRewardSettings,
  XpLedgerPage,
} from '../../contracts';
import { can } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import { type OpLog, silentLog, startOp } from '../../core/oplog';
import { buildPage, normalizePage } from '../../core/pagination';
import { counter } from '../../core/telemetry';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { isUniqueViolation, pgConstraint } from '../../db/pg-errors';
import type { AuditService } from '../audit';
import {
  BadgeKeyTakenError,
  BadgeNotFoundError,
  BoardNotFoundError,
  NotAMemberError,
} from './rewards.errors';
import { HEAD_ROWS, type RewardsRepository, type Row } from './rewards.repository';

const CACHE_ENTRIES = 500;

type BoardRow = Awaited<ReturnType<RewardsRepository['boardRows']>>[number];
type Kind = 'batch' | 'program';
type Period = 'week' | 'all';

export function createRewardsService(deps: {
  db: Pick<Database, 'withTenant' | 'withoutTenant'>;
  rewardsRepo: RewardsRepository;
  auditService: Pick<AuditService, 'recordIn'>;
  config?: { cacheTtlMs?: number; awardBatch?: number; boardBatch?: number };
  log?: OpLog;
  clock?: () => Date;
}) {
  const { db, rewardsRepo: repo, auditService: audit } = deps;
  const log = deps.log ?? silentLog;
  const clock = deps.clock ?? (() => new Date());
  const ttl = deps.config?.cacheTtlMs ?? 30_000;
  const awardBatch = deps.config?.awardBatch ?? 200;
  const boardBatch = deps.config?.boardBatch ?? 20;

  // The head of a board. Used only while the board's version (read in the same request) is the one it was read at.
  const top = new Map<string, { stamp: string; until: number; rows: BoardRow[] }>();

  const tenantOf = (ctx: RequestContext): string => {
    if (!ctx.tenantId) throw new ForbiddenError();
    return ctx.tenantId;
  };
  const manager = (ctx: RequestContext): string => {
    if (!ctx.tenantId || !can(ctx, 'reward.manage')) throw new ForbiddenError();
    return ctx.tenantId;
  };

  return {
    async myRewards(ctx: RequestContext): Promise<MyRewards> {
      const t = tenantOf(ctx);
      const doc = await db.withTenant(t, (tx) => repo.myRewards(tx, t, ctx.userId, clock()), {
        userId: ctx.userId,
      });
      if (!doc) throw new NotAMemberError();
      return doc as unknown as MyRewards;
    },

    async myLedger(
      ctx: RequestContext,
      q: { limit?: number | undefined; after?: string | undefined },
    ): Promise<XpLedgerPage> {
      const t = tenantOf(ctx);
      const page = normalizePage(q);
      const rows = await db.withTenant(t, (tx) =>
        repo.myLedger(tx, t, ctx.userId, { limit: page.limit, after: page.after ?? null }),
      );
      return buildPage(rows as { id: string }[], page.limit) as unknown as XpLedgerPage;
    },

    // ---------------------------------------------------------------- badges and rules
    async listBadges(ctx: RequestContext): Promise<{ items: BadgeDto[] }> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        await repo.ensureDefaultBadges(tx, t);
        return { items: (await repo.listBadges(tx, t)) as unknown as BadgeDto[] };
      });
    },

    async createBadge(
      ctx: RequestContext,
      input: {
        key: string;
        name: string;
        description?: string | undefined;
        metric: string;
        threshold: number;
      },
    ): Promise<BadgeDto> {
      const t = manager(ctx);
      const id = newId();
      try {
        return await db.withTenant(t, async (tx) => {
          const row = await repo.insertBadge(tx, t, {
            id,
            key: input.key,
            name: input.name.trim(),
            description: (input.description ?? '').trim(),
            metric: input.metric,
            threshold: input.threshold,
          });
          await audit.recordIn(tx, t, {
            actorUserId: ctx.userId,
            action: 'badge.create',
            targetType: 'badge',
            targetId: id,
            metadata: { key: input.key, metric: input.metric, threshold: input.threshold },
          });
          return row as unknown as BadgeDto;
        });
      } catch (err) {
        if (isUniqueViolation(err) && pgConstraint(err) === 'badges_key_key')
          throw new BadgeKeyTakenError();
        throw err;
      }
    },

    async patchBadge(
      ctx: RequestContext,
      id: string,
      p: {
        name?: string | undefined;
        description?: string | undefined;
        threshold?: number | undefined;
        archived?: boolean | undefined;
      },
    ): Promise<BadgeDto> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        const change = {
          ...(p.name !== undefined ? { name: p.name.trim() } : {}),
          ...(p.description !== undefined ? { description: p.description.trim() } : {}),
          ...(p.threshold !== undefined ? { threshold: p.threshold } : {}),
          ...(p.archived !== undefined ? { archived: p.archived } : {}),
        };
        const row = await repo.patchBadge(tx, t, id, change);
        if (!row) throw new BadgeNotFoundError();
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'badge.update',
          targetType: 'badge',
          targetId: id,
          metadata: { changed: Object.keys(change) },
        });
        return row as unknown as BadgeDto;
      });
    },

    async getSettings(ctx: RequestContext): Promise<RewardSettings> {
      const t = manager(ctx);
      return (await db.withTenant(t, (tx) => repo.settings(tx, t))) as unknown as RewardSettings;
    },

    async updateSettings(ctx: RequestContext, body: UpdateRewardSettings): Promise<RewardSettings> {
      const t = manager(ctx);
      return db.withTenant(t, async (tx) => {
        await repo.lockSettings(tx, t); // read-merge-write: one admin at a time
        const before = await repo.settings(tx, t);
        const after: Row = { ...before, ...body };
        await repo.saveSettings(tx, t, after);
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'rewards.settings_changed',
          targetType: 'tenant',
          targetId: t,
          metadata: { before, after },
        });
        return after as unknown as RewardSettings;
      });
    },

    // ---------------------------------------------------------------- leaderboards
    async myBoards(ctx: RequestContext): Promise<MyBoards> {
      const t = tenantOf(ctx);
      const rows = await db.withTenant(t, (tx) => repo.myBoards(tx, t, ctx.userId, clock()), {
        userId: ctx.userId,
      });
      return {
        boards: rows.map((r) => ({
          ...(r as unknown as MyBoards['boards'][number]),
          asOf: r.asOf ? new Date(r.asOf as string).toISOString() : null,
        })),
      };
    },

    async board(
      ctx: RequestContext,
      kind: Kind,
      boardId: string,
      q: { period?: Period | undefined; after?: number | undefined; limit?: number | undefined },
    ): Promise<BoardPage> {
      const t = tenantOf(ctx);
      const period = q.period ?? 'all';
      const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
      const after = q.after ?? 0;
      return db.withTenant(
        t,
        async (tx) => {
          const now = clock();
          const head = await repo.boardHeader(tx, t, ctx.userId, { kind, boardId, period, now });
          // a board that is not yours to see and a board that does not exist look the same
          if (!head.exists || !(head.enrolled || can(ctx, 'training.read')))
            throw new BoardNotFoundError();
          let rows: BoardRow[] = [];
          // the head was cut off: there may be rows after it even if filtering left a page that is not full
          let headFull = false;
          if (head.version !== null && head.current) {
            if (after === 0) {
              const key = `${t}:${kind}:${boardId}:${period}`;
              const stamp = `${head.version}:${head.refreshedAt}`;
              const hit = top.get(key);
              if (hit && hit.stamp === stamp && hit.until > now.getTime()) {
                counter('lms_leaderboard_cache_total').add(1, { result: 'hit' });
                rows = hit.rows;
              } else {
                counter('lms_leaderboard_cache_total').add(1, { result: 'miss' });
                rows = await repo.boardRows(tx, t, {
                  kind,
                  boardId,
                  period,
                  after: 0,
                  limit: HEAD_ROWS,
                });
                if (top.size >= CACHE_ENTRIES) top.delete(top.keys().next().value as string);
                top.set(key, { stamp, until: now.getTime() + ttl, rows });
              }
              headFull = rows.length === HEAD_ROWS;
              if (head.gone.length > 0) {
                const gone = new Set(head.gone);
                rows = rows.filter((r) => !gone.has(r.membershipId));
              }
            } else {
              rows = await repo.boardRows(tx, t, {
                kind,
                boardId,
                period,
                after,
                limit: limit + 1,
              });
            }
          }
          const items = rows.slice(0, limit).map((r) => {
            const isMe = r.membershipId === head.membershipId;
            return {
              rank: r.rank,
              xp: r.xp,
              displayName: isMe ? head.myName : r.displayName,
              isMe,
            };
          });
          return {
            kind,
            boardId,
            period,
            asOf: head.refreshedAt ? new Date(head.refreshedAt).toISOString() : null,
            items,
            nextCursor: rows.length > limit || headFull ? (items.at(-1)?.rank ?? null) : null,
            me: head.current ? head.me : null,
          };
        },
        { userId: ctx.userId },
      );
    },

    async preference(ctx: RequestContext): Promise<{ showName: boolean }> {
      const t = tenantOf(ctx);
      const showName = await db.withTenant(t, (tx) => repo.preference(tx, t, ctx.userId));
      if (showName === null) throw new NotAMemberError();
      return { showName };
    },

    async setPreference(ctx: RequestContext, showName: boolean): Promise<{ showName: boolean }> {
      const t = tenantOf(ctx);
      return db.withTenant(t, async (tx) => {
        const membershipId = await repo.setPreference(tx, t, ctx.userId, showName, clock());
        if (!membershipId) throw new NotAMemberError();
        await audit.recordIn(tx, t, {
          actorUserId: ctx.userId,
          action: 'leaderboard.preference',
          targetType: 'membership',
          targetId: membershipId,
          metadata: { showName },
        });
        return { showName };
      });
    },

    // ---------------------------------------------------------------- worker
    /** turns the waiting events of every college into ledger rows, a bounded batch of learners at a time */
    async award(opts: { signal?: AbortSignal; maxBatches?: number; now?: Date } = {}) {
      const maxBatches = opts.maxBatches ?? 20;
      const tenants = await db.withoutTenant((c) => repo.awardTenants(c, opts.now ?? clock()));
      const total = { tenants: tenants.length, learners: 0, awards: 0, remaining: 0 };
      for (const tenantId of tenants) {
        if (opts.signal?.aborted) break;
        const op = startOp(log, 'rewards.award', { tenantId });
        const done = { learners: 0, awards: 0, remaining: 0 };
        try {
          for (let i = 0; i < maxBatches && !opts.signal?.aborted; i++) {
            const r = await db.withoutTenant((c) =>
              repo.awardRun(c, tenantId, opts.now ?? clock(), awardBatch),
            );
            done.learners += r.learners;
            done.awards += r.awards;
            done.remaining = r.due;
            if (r.due === 0) break;
          }
        } catch (err) {
          op.fail(err, done);
          throw err;
        }
        counter('lms_xp_awards_total').add(done.awards);
        op.finish(done);
        total.learners += done.learners;
        total.awards += done.awards;
        total.remaining += done.remaining;
      }
      return total;
    },

    async refreshBoards(opts: { signal?: AbortSignal; maxBatches?: number; now?: Date } = {}) {
      const maxBatches = opts.maxBatches ?? 20;
      const tenants = await db.withoutTenant((c) => repo.boardTenants(c, opts.now ?? clock()));
      const total = { tenants: tenants.length, boards: 0, remaining: 0 };
      for (const tenantId of tenants) {
        if (opts.signal?.aborted) break;
        const op = startOp(log, 'leaderboards.refresh', { tenantId });
        const done = { boards: 0, remaining: 0 };
        try {
          for (let i = 0; i < maxBatches && !opts.signal?.aborted; i++) {
            const r = await db.withoutTenant((c) =>
              repo.boardRun(c, tenantId, opts.now ?? clock(), boardBatch),
            );
            done.boards += r.boards;
            done.remaining = r.remaining;
            if (r.remaining === 0) break;
          }
        } catch (err) {
          op.fail(err, done);
          throw err;
        }
        counter('lms_leaderboard_rebuilds_total').add(done.boards);
        op.finish(done);
        total.boards += done.boards;
        total.remaining += done.remaining;
      }
      return total;
    },
  };
}
export type RewardsService = ReturnType<typeof createRewardsService>;
