import { createHash } from 'node:crypto';
import { TooManyRequestsError } from '../../core/errors';
import { AilabBudgetExceededError, type LlmGuard, type LlmRequest } from '../../core/llm';
import { type OpLog, silentLog } from '../../core/oplog';
import type { StrictLimiter } from '../../core/rate-limit/strict';
import { counter } from '../../core/telemetry';
import { cleanText } from '../../core/unstorable-text';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { AilabDisabledError, NotAMemberError } from './ailab.errors';
import type { AilabRepository } from './ailab.repository';

// THE ONE WAY a domain of the lab calls the model (ADR 0032; parts 2-4 reuse it). Order, and what each step costs in round trips:
//   1. a per-member burst limit (the strict tier, shared store);
//   2. ONE transaction: member + college settings + cached answer in one statement, then, on a miss, the budget reservation;
//   3. the guarded model call (deadline, retries, breaker, concurrency limit) with NO database connection held;
//   4. ONE transaction: cache the answer, log the call (no text), count the month, keep what the person asked (when asked to).
// A failure of the model or of its guard gives the reserved call back. A cache hit costs no budget.

export interface GatewayRequest extends LlmRequest {
  /** 'rag_ask' | 'sample' | later 'prompt' | 'data' | 'security' */
  feature: 'rag_ask' | 'sample' | 'prompt' | 'data' | 'security';
  /** answer from / store into the cache. Off where variance is the point (the sampling lab). */
  useCache: boolean;
  /** keep the person's question and the answer (personal data: 30 days, exported, erased) */
  remember?: { kind: 'rag_ask' | 'sample'; prompt: string };
}
export interface GatewayResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cached: boolean;
}

export function createAilabGateway(deps: {
  db: Pick<Database, 'withTenant'>;
  repo: AilabRepository;
  guard: LlmGuard;
  limiter?: StrictLimiter | null;
  config?: { cacheTtlMs?: number; burstPerMinute?: number };
  log?: OpLog;
  clock?: () => Date;
}) {
  const { db, repo, guard } = deps;
  const log = deps.log ?? silentLog;
  const clock = deps.clock ?? (() => new Date());
  const ttl = deps.config?.cacheTtlMs ?? 24 * 3600_000;
  const burst = deps.config?.burstPerMinute ?? 20;

  const keyOf = (tenantId: string, req: GatewayRequest): string =>
    createHash('sha256')
      .update(
        JSON.stringify([tenantId, guard.provider.model, req.temperature, req.system, req.user]),
      )
      .digest('hex');

  // the model's reply is untrusted: a character the database cannot hold must not fail the write of a call that was already made
  const callModel = async (req: GatewayRequest) => {
    const r = await guard.call(req);
    return { ...r, text: cleanText(r.text) };
  };

  return {
    async run(
      ctx: { tenantId: string; userId: string },
      req: GatewayRequest,
    ): Promise<GatewayResult> {
      const t = ctx.tenantId;
      if (deps.limiter) {
        const hit = await deps.limiter.hit(`ailab|${t}|${ctx.userId}`, 60_000);
        if (hit.count > burst) {
          counter(
            'lms_ailab_rate_limited_total',
            'AI calls refused by the per-member burst limit',
          ).add(1);
          throw new TooManyRequestsError(
            'rate_limited',
            'Slow down a little and try again in a moment',
          );
        }
      }
      const now = clock();
      const key = req.useCache ? keyOf(t, req) : null;

      const gate = await db.withTenant(t, async (tx) => {
        const g = await repo.gate(tx, t, ctx.userId, key, now);
        if (!g.membershipId) throw new NotAMemberError();
        if (g.settings.enabled !== true) throw new AilabDisabledError();
        if (g.cached) {
          counter('lms_ailab_cache_hits_total', 'AI answers served from the cache').add(1, {
            feature: req.feature,
          });
          await repo.recordCall(tx, t, {
            id: newId(),
            membershipId: g.membershipId,
            feature: req.feature,
            status: 'cache_hit',
            inputTokens: 0,
            outputTokens: 0,
            latencyMs: 0,
            now,
          });
          if (req.remember)
            await repo.insertInteraction(tx, t, {
              id: newId(),
              membershipId: g.membershipId,
              kind: req.remember.kind,
              prompt: req.remember.prompt,
              answer: g.cached.response,
              now,
            });
          return { membershipId: g.membershipId, cached: g.cached };
        }
        const verdict = await repo.reserve(tx, t, g.membershipId, now, {
          member: Number(g.settings.dailyCallsPerMember),
          tenant: Number(g.settings.dailyCallsPerTenant),
        });
        if (verdict !== 'ok') {
          counter('lms_ailab_budget_refusals_total', 'AI calls refused by the daily budget').add(
            1,
            {
              scope: verdict === 'member_cap' ? 'member' : 'college',
            },
          );
          throw new AilabBudgetExceededError(verdict === 'member_cap' ? 'member' : 'college');
        }
        return { membershipId: g.membershipId, cached: null };
      });

      if (gate.cached) {
        return {
          text: gate.cached.response,
          inputTokens: gate.cached.inputTokens,
          outputTokens: gate.cached.outputTokens,
          cached: true,
        };
      }

      let result: Awaited<ReturnType<LlmGuard['call']>>;
      try {
        result = await callModel(req);
      } catch (err) {
        // infrastructure failure: the call is given back and logged (no text). A failure of THIS bookkeeping must not hide the first one.
        try {
          await db.withTenant(t, async (tx) => {
            await repo.refund(tx, t, gate.membershipId, now);
            await repo.recordCall(tx, t, {
              id: newId(),
              membershipId: gate.membershipId,
              feature: req.feature,
              status: 'error',
              inputTokens: 0,
              outputTokens: 0,
              latencyMs: 0,
              now: clock(),
            });
          });
        } catch (bookkeeping) {
          log.error(
            {
              op: 'ailab.refund',
              tenantId: t,
              errorClass: (bookkeeping as Error).constructor.name,
            },
            'ailab refund failed',
          );
        }
        throw err;
      }

      const done = clock();
      await db.withTenant(t, async (tx) => {
        if (key)
          await repo.cachePut(tx, t, {
            keyHash: key,
            model: guard.provider.model,
            response: result.text,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            createdBy: gate.membershipId,
            now: done,
            expiresAt: new Date(done.getTime() + ttl),
          });
        await repo.recordCall(tx, t, {
          id: newId(),
          membershipId: gate.membershipId,
          feature: req.feature,
          status: 'ok',
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          latencyMs: result.latencyMs,
          now: done,
        });
        if (req.remember)
          await repo.insertInteraction(tx, t, {
            id: newId(),
            membershipId: gate.membershipId,
            kind: req.remember.kind,
            prompt: req.remember.prompt,
            answer: result.text,
            now: done,
          });
      });
      return {
        text: result.text,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        cached: false,
      };
    },

    /**
     * For a caller that has ALREADY reserved the call (the Prompt Arena reserves a whole run's calls in one statement when the run starts and
     * calls the model from the worker, ADR 0033). Same guard, cache, log and privacy rules as run(), but: no burst limit (the run route has its
     * own), no reservation, and NO refund here: the caller refunds in the same statement that records the case (a cache hit comes back with
     * cached = true, a failure is thrown), so that the state of the case and its refund can never disagree.
     */
    async runReserved(
      ctx: { tenantId: string; membershipId: string },
      req: GatewayRequest,
    ): Promise<GatewayResult> {
      const t = ctx.tenantId;
      const now = clock();
      const key = req.useCache ? keyOf(t, req) : null;
      const cached = await db.withTenant(t, async (tx) => {
        const g = await repo.gateByMember(tx, t, ctx.membershipId, key, now);
        if (!g.active) throw new NotAMemberError();
        if (g.settings.enabled !== true) throw new AilabDisabledError();
        if (g.cached) {
          counter('lms_ailab_cache_hits_total', 'AI answers served from the cache').add(1, {
            feature: req.feature,
          });
          await repo.recordCall(tx, t, {
            id: newId(),
            membershipId: ctx.membershipId,
            feature: req.feature,
            status: 'cache_hit',
            inputTokens: 0,
            outputTokens: 0,
            latencyMs: 0,
            now,
          });
        }
        return g.cached;
      });
      if (cached) {
        return {
          text: cached.response,
          inputTokens: cached.inputTokens,
          outputTokens: cached.outputTokens,
          cached: true,
        };
      }
      let result: Awaited<ReturnType<LlmGuard['call']>>;
      try {
        result = await callModel(req);
      } catch (err) {
        try {
          await db.withTenant(t, (tx) =>
            repo.recordCall(tx, t, {
              id: newId(),
              membershipId: ctx.membershipId,
              feature: req.feature,
              status: 'error',
              inputTokens: 0,
              outputTokens: 0,
              latencyMs: 0,
              now: clock(),
            }),
          );
        } catch (bookkeeping) {
          log.error(
            {
              op: 'ailab.call_log',
              tenantId: t,
              errorClass: (bookkeeping as Error).constructor.name,
            },
            'ailab call log failed',
          );
        }
        throw err;
      }
      const done = clock();
      await db.withTenant(t, async (tx) => {
        if (key)
          await repo.cachePut(tx, t, {
            keyHash: key,
            model: guard.provider.model,
            response: result.text,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            createdBy: ctx.membershipId,
            now: done,
            expiresAt: new Date(done.getTime() + ttl),
          });
        await repo.recordCall(tx, t, {
          id: newId(),
          membershipId: ctx.membershipId,
          feature: req.feature,
          status: 'ok',
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          latencyMs: result.latencyMs,
          now: done,
        });
      });
      return {
        text: result.text,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        cached: false,
      };
    },
  };
}
export type AilabGateway = ReturnType<typeof createAilabGateway>;
