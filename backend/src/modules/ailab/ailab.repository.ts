import { type SQL, sql } from 'drizzle-orm';
import { SETTINGS_LOCK_CLASS, settingsLockKey } from '../../core/locks';
import type { Executor } from '../../db/client';

// SQL only. The shared foundation of every domain of the lab: settings, the member, the cache, the daily budget, the call log,
// the monthly usage and what a person asked. Every statement runs inside db.withTenant (row-level security), never on its own.

export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;
const today = (t: string, now: Date): SQL => sql`lms.local_day(${ts(now)}, lms.tenant_tz(${U(t)}))`;

export interface CacheEntry {
  response: string;
  inputTokens: number;
  outputTokens: number;
}

export function createAilabRepository() {
  return {
    async membershipId(tx: Executor, t: string, userId: string): Promise<string | null> {
      const r = await tx.execute(
        sql`SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'`,
      );
      return ((r.rows[0] as Row | undefined)?.id as string | undefined) ?? null;
    },

    // ---------------------------------------------------------------- settings
    async settings(tx: Executor, t: string): Promise<Row> {
      const r = await tx.execute(sql`SELECT lms.ailab_settings(${U(t)}) AS s`);
      return (r.rows[0] as Row).s as Row;
    },
    /** first statement of a settings PATCH: one writer at a time per college (core/locks.ts) */
    async lockSettings(tx: Executor, t: string): Promise<void> {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${settingsLockKey(t)}::text, ${SETTINGS_LOCK_CLASS}::bigint))`,
      );
    },
    async saveSettings(tx: Executor, t: string, value: Row): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.tenant_settings (id, tenant_id, key, value)
        VALUES (lms.uuid_v7(), ${U(t)}, 'ailab', ${JSON.stringify(value)}::jsonb)
        ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
    },

    // ---------------------------------------------------------------- the call pipeline (ailab.gateway.ts)
    /** the member, the college's settings and the cached answer (when asked for and not expired): ONE statement */
    async gate(
      tx: Executor,
      t: string,
      userId: string,
      keyHash: string | null,
      now: Date,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      cached: CacheEntry | null;
    }> {
      const r = await tx.execute(sql`
        SELECT (SELECT tm.id FROM lms.tenant_memberships tm
                 WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active') AS "membershipId",
               lms.ailab_settings(${U(t)}) AS settings,
               (SELECT json_build_object('response', c.response, 'inputTokens', c.input_tokens, 'outputTokens', c.output_tokens)
                  FROM lms.ailab_llm_cache c
                 WHERE ${keyHash}::text IS NOT NULL AND c.tenant_id = ${U(t)} AND c.key_hash = ${keyHash}::text
                   AND c.expires_at > ${ts(now)}) AS cached`);
      const row = r.rows[0] as {
        membershipId: string | null;
        settings: Row;
        cached: CacheEntry | null;
      };
      return row;
    },

    /** like gate(), for a caller that holds a membership id (the worker of a Prompt Arena run) */
    async gateByMember(
      tx: Executor,
      t: string,
      membershipId: string,
      keyHash: string | null,
      now: Date,
    ): Promise<{ active: boolean; settings: Row; cached: CacheEntry | null }> {
      const r = await tx.execute(sql`
        SELECT EXISTS (SELECT 1 FROM lms.tenant_memberships tm
                        WHERE tm.tenant_id = ${U(t)} AND tm.id = ${U(membershipId)} AND tm.status = 'active') AS active,
               lms.ailab_settings(${U(t)}) AS settings,
               (SELECT json_build_object('response', c.response, 'inputTokens', c.input_tokens, 'outputTokens', c.output_tokens)
                  FROM lms.ailab_llm_cache c
                 WHERE ${keyHash}::text IS NOT NULL AND c.tenant_id = ${U(t)} AND c.key_hash = ${keyHash}::text
                   AND c.expires_at > ${ts(now)}) AS cached`);
      return r.rows[0] as { active: boolean; settings: Row; cached: CacheEntry | null };
    },

    /**
     * ONE statement reserves a call: the member's counter of the college-local day only moves while below its cap
     * (INSERT .. ON CONFLICT DO UPDATE .. WHERE calls < cap RETURNING), then the college's. A cache hit never gets here.
     */
    async reserve(
      tx: Executor,
      t: string,
      membershipId: string,
      now: Date,
      caps: { member: number; tenant: number },
    ): Promise<'ok' | 'member_cap' | 'tenant_cap'> {
      const r = await tx.execute(sql`
        WITH d AS (SELECT ${today(t, now)} AS day),
        m AS (
          INSERT INTO lms.ailab_budget_days (tenant_id, membership_id, day, calls)
          SELECT ${U(t)}, ${U(membershipId)}, d.day, 1 FROM d
          ON CONFLICT (tenant_id, membership_id, day)
            DO UPDATE SET calls = ailab_budget_days.calls + 1 WHERE ailab_budget_days.calls < ${caps.member}
          RETURNING calls),
        c AS (
          INSERT INTO lms.ailab_budget_tenant_days (tenant_id, day, calls)
          SELECT ${U(t)}, d.day, 1 FROM d WHERE EXISTS (SELECT 1 FROM m)
          ON CONFLICT (tenant_id, day)
            DO UPDATE SET calls = ailab_budget_tenant_days.calls + 1 WHERE ailab_budget_tenant_days.calls < ${caps.tenant}
          RETURNING calls)
        SELECT (SELECT calls FROM m) AS member_calls, (SELECT calls FROM c) AS tenant_calls`);
      const row = r.rows[0] as { member_calls: number | null; tenant_calls: number | null };
      if (row.member_calls === null) return 'member_cap';
      if (row.tenant_calls === null) {
        await this.refund(tx, t, membershipId, now, { tenant: false });
        return 'tenant_cap';
      }
      return 'ok';
    },

    /** an infrastructure failure gives the call back (never below zero) */
    async refund(
      tx: Executor,
      t: string,
      membershipId: string,
      now: Date,
      opts: { tenant?: boolean } = {},
    ): Promise<void> {
      await tx.execute(sql`
        WITH d AS (SELECT ${today(t, now)} AS day),
        m AS (UPDATE lms.ailab_budget_days b SET calls = greatest(b.calls - 1, 0) FROM d
               WHERE b.tenant_id = ${U(t)} AND b.membership_id = ${U(membershipId)} AND b.day = d.day RETURNING 1)
        UPDATE lms.ailab_budget_tenant_days b SET calls = greatest(b.calls - 1, 0) FROM d
         WHERE ${opts.tenant === false ? sql`false` : sql`true`} AND b.tenant_id = ${U(t)} AND b.day = d.day`);
    },

    async cachePut(
      tx: Executor,
      t: string,
      e: {
        keyHash: string;
        model: string;
        response: string;
        inputTokens: number;
        outputTokens: number;
        createdBy: string;
        now: Date;
        expiresAt: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_llm_cache (tenant_id, key_hash, model, response, input_tokens, output_tokens, created_by, created_at, expires_at)
        VALUES (${U(t)}, ${e.keyHash}, ${e.model}, ${e.response}, ${e.inputTokens}, ${e.outputTokens}, ${U(e.createdBy)},
                ${ts(e.now)}, ${ts(e.expiresAt)})
        ON CONFLICT (tenant_id, key_hash) DO UPDATE SET response = EXCLUDED.response, input_tokens = EXCLUDED.input_tokens,
          output_tokens = EXCLUDED.output_tokens, created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at,
          expires_at = EXCLUDED.expires_at`);
    },

    /** the call log line (no text) and, for a real call, the college's month: ONE statement */
    async recordCall(
      tx: Executor,
      t: string,
      c: {
        id: string;
        membershipId: string;
        feature: string;
        status: 'ok' | 'cache_hit' | 'error' | 'refused';
        inputTokens: number;
        outputTokens: number;
        latencyMs: number;
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        WITH l AS (
          INSERT INTO lms.ailab_llm_calls (tenant_id, id, membership_id, feature, status, input_tokens, output_tokens, latency_ms, created_at)
          VALUES (${U(t)}, ${U(c.id)}, ${U(c.membershipId)}, ${c.feature}, ${c.status}, ${c.inputTokens}, ${c.outputTokens},
                  ${c.latencyMs}, ${ts(c.now)})
          RETURNING 1)
        INSERT INTO lms.ailab_usage_months (tenant_id, month, calls, input_tokens, output_tokens)
        SELECT ${U(t)}, date_trunc('month', ${today(t, c.now)}::timestamp)::date, 1, ${c.inputTokens}, ${c.outputTokens}
         WHERE ${c.status === 'ok'}::boolean
        ON CONFLICT (tenant_id, month) DO UPDATE SET calls = ailab_usage_months.calls + 1,
          input_tokens = ailab_usage_months.input_tokens + EXCLUDED.input_tokens,
          output_tokens = ailab_usage_months.output_tokens + EXCLUDED.output_tokens`);
    },

    async insertInteraction(
      tx: Executor,
      t: string,
      i: {
        id: string;
        membershipId: string;
        kind: 'rag_ask' | 'sample';
        prompt: string;
        answer: string;
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_interactions (tenant_id, id, membership_id, kind, prompt, answer, created_at)
        VALUES (${U(t)}, ${U(i.id)}, ${U(i.membershipId)}, ${i.kind}, ${i.prompt.slice(0, 4000)}, ${i.answer.slice(0, 20000)}, ${ts(i.now)})`);
    },

    async callsUsedToday(
      tx: Executor,
      t: string,
      membershipId: string,
      now: Date,
    ): Promise<number> {
      const r = await tx.execute(sql`
        SELECT coalesce((SELECT b.calls FROM lms.ailab_budget_days b
                          WHERE b.tenant_id = ${U(t)} AND b.membership_id = ${U(membershipId)} AND b.day = ${today(t, now)}), 0) AS n`);
      return Number((r.rows[0] as Row).n);
    },

    // ---------------------------------------------------------------- the worker (no tenant context: a definer function)
    async purge(c: Executor, now: Date, batch: number): Promise<number> {
      const r = await c.execute(sql`SELECT lms.ailab_purge(${ts(now)}, ${batch}) AS n`);
      return Number((r.rows[0] as Row).n);
    },
  };
}
export type AilabRepository = ReturnType<typeof createAilabRepository>;
