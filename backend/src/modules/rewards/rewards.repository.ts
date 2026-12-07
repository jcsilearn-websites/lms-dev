import { type SQL, sql } from 'drizzle-orm';
import { SETTINGS_LOCK_CLASS, settingsLockKey } from '../../core/locks';
import type { Executor } from '../../db/client';

// SQL only. Every read of a learner is ONE statement; the caller's membership is found from the session's user id, never from the
// request, so a learner reads only their own rows. Awarding and the boards are database functions (migrations 0091, 0092).

export type Row = Record<string, unknown>;

/** how many rows of the head of a board one cached entry holds */
export const HEAD_ROWS = 101;

const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;
const me = (t: string, userId: string): SQL =>
  sql`me AS (SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)})`;
const badgeColumns = sql`b.id, b.key, b.name, b.description, b.metric, b.threshold, (b.status = 'archived') AS archived`;

export function createRewardsRepository() {
  return {
    // ---------------------------------------------------------------- my XP
    async myRewards(tx: Executor, t: string, userId: string, now: Date): Promise<Row | null> {
      const r = await tx.execute(sql`
        WITH ${me(t, userId)}
        SELECT json_build_object(
          'totalXp', coalesce(r.total_xp, 0), 'itemsCompleted', coalesce(r.items_completed, 0),
          'assessmentsPassed', coalesce(r.assessments_passed, 0), 'milestones', coalesce(r.milestones, 0),
          'certificates', coalesce(r.certificates, 0),
          'currentStreak', lms.streak_current(r.streak_run, r.last_active_day, r.last_bridge_day,
                                              lms.local_day(${ts(now)}, lms.tenant_tz(${U(t)}))),
          'longestStreak', coalesce(r.longest_streak, 0), 'lastActiveDay', r.last_active_day,
          'today', lms.local_day(${ts(now)}, lms.tenant_tz(${U(t)})),
          -- the rule of lms.reward_recompute: one missed day is forgiven when no other such gap was in the 7 days before
          'forgivenDays', coalesce((
            SELECT json_agg(f.day - 1 ORDER BY f.day DESC) FROM (
              SELECT g.day FROM (
                SELECT r2.day, r2.gap, count(*) FILTER (WHERE r2.gap = 2) OVER (ORDER BY r2.day
                         RANGE BETWEEN interval '7 days' PRECEDING AND interval '1 day' PRECEDING) AS before
                  FROM (SELECT d.local_day AS day, d.local_day - lag(d.local_day) OVER (ORDER BY d.local_day) AS gap
                          FROM (SELECT DISTINCT l.local_day FROM lms.xp_ledger l
                                 WHERE l.tenant_id = ${U(t)} AND l.membership_id = me.id) d) r2) g
               WHERE g.gap = 2 AND g.before = 0
               ORDER BY g.day DESC LIMIT 30) f), '[]'::json),
          'badges', coalesce((SELECT json_agg(json_build_object('id', b.id, 'key', b.key, 'name', b.name,
                                     'description', b.description, 'awardedAt', lb.awarded_at) ORDER BY lb.awarded_at, b.key)
                                FROM lms.learner_badges lb
                                JOIN lms.badges b ON b.tenant_id = lb.tenant_id AND b.id = lb.badge_id
                               WHERE lb.tenant_id = ${U(t)} AND lb.membership_id = me.id), '[]'::json),
          'asOf', r.updated_at) AS doc
          FROM me LEFT JOIN lms.learner_rewards r ON r.tenant_id = ${U(t)} AND r.membership_id = me.id`);
      return ((r.rows[0] as Row | undefined)?.doc as Row | undefined) ?? null;
    },
    async myLedger(
      tx: Executor,
      t: string,
      userId: string,
      o: { limit: number; after: string | null },
    ): Promise<Row[]> {
      const r = await tx.execute(sql`
        WITH ${me(t, userId)}
        SELECT l.id, l.source_type AS source, l.source_id AS "sourceId", l.points,
               to_char(l.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "occurredAt",
               l.local_day::text AS day
          FROM me JOIN lms.xp_ledger l ON l.tenant_id = ${U(t)} AND l.membership_id = me.id
         WHERE ${o.after}::uuid IS NULL OR l.id < ${o.after}::uuid
         ORDER BY l.id DESC LIMIT ${o.limit + 1}`);
      return r.rows as Row[];
    },

    // ---------------------------------------------------------------- badges and rules
    async ensureDefaultBadges(tx: Executor, t: string): Promise<void> {
      await tx.execute(sql`SELECT lms.badge_defaults(${U(t)})`);
    },
    async listBadges(tx: Executor, t: string): Promise<Row[]> {
      const r = await tx.execute(sql`SELECT ${badgeColumns} FROM lms.badges b
        WHERE b.tenant_id = ${U(t)} ORDER BY b.metric, b.threshold, b.key LIMIT 200`);
      return r.rows as Row[];
    },
    async insertBadge(
      tx: Executor,
      t: string,
      b: {
        id: string;
        key: string;
        name: string;
        description: string;
        metric: string;
        threshold: number;
      },
    ): Promise<Row> {
      const r = await tx.execute(sql`
        INSERT INTO lms.badges AS b (tenant_id, id, key, name, description, metric, threshold)
        VALUES (${U(t)}, ${U(b.id)}, ${b.key}, ${b.name}, ${b.description}, ${b.metric}, ${b.threshold})
        RETURNING ${badgeColumns}`);
      return r.rows[0] as Row;
    },
    async patchBadge(
      tx: Executor,
      t: string,
      id: string,
      p: { name?: string; description?: string; threshold?: number; archived?: boolean },
    ): Promise<Row | null> {
      const r = await tx.execute(sql`
        UPDATE lms.badges AS b SET
          name = coalesce(${p.name ?? null}::text, b.name),
          description = coalesce(${p.description ?? null}::text, b.description),
          threshold = coalesce(${p.threshold ?? null}::integer, b.threshold),
          status = CASE ${p.archived ?? null}::boolean WHEN true THEN 'archived' WHEN false THEN 'active' ELSE b.status END
         WHERE b.tenant_id = ${U(t)} AND b.id = ${U(id)}
        RETURNING ${badgeColumns}`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    /** first statement of a settings PATCH: one writer at a time per college (core/locks.ts) */
    async lockSettings(tx: Executor, t: string): Promise<void> {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${settingsLockKey(t)}::text, ${SETTINGS_LOCK_CLASS}::bigint))`,
      );
    },
    async settings(tx: Executor, t: string): Promise<Row> {
      const r = await tx.execute(sql`SELECT lms.reward_settings(${U(t)}) AS s`);
      return (r.rows[0] as Row).s as Row;
    },
    async saveSettings(tx: Executor, t: string, value: Row): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.tenant_settings (id, tenant_id, key, value)
        VALUES (lms.uuid_v7(), ${U(t)}, 'rewards', ${JSON.stringify(value)}::jsonb)
        ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
    },

    // ---------------------------------------------------------------- boards
    async myBoards(tx: Executor, t: string, userId: string, now: Date): Promise<Row[]> {
      const r = await tx.execute(sql`
        WITH ${me(t, userId)},
        week AS (SELECT date_trunc('week', lms.local_day(${ts(now)}, lms.tenant_tz(${U(t)}))::timestamp)::date AS start),
        mine AS (SELECT bl.batch_id, bl.program_id FROM me
                   JOIN lms.batch_learners bl ON bl.tenant_id = ${U(t)} AND bl.membership_id = me.id AND bl.status = 'active'),
        boards AS (
          SELECT 'batch' AS kind, m.batch_id AS id, b.name AS title
            FROM mine m JOIN lms.training_batches b ON b.tenant_id = ${U(t)} AND b.id = m.batch_id
          UNION
          SELECT 'program', m.program_id, p.title
            FROM mine m JOIN lms.training_programs p ON p.tenant_id = ${U(t)} AND p.id = m.program_id)
        SELECT b.kind, b.id AS "boardId", b.title, s.refreshed_at AS "asOf",
               CASE WHEN s.week_start >= week.start THEN
                 (SELECT json_build_object('rank', x.rank, 'xp', x.xp) FROM lms.leaderboard_rows x
                   WHERE x.tenant_id = ${U(t)} AND x.board_kind = b.kind AND x.board_id = b.id AND x.period = 'week'
                     AND x.membership_id = me.id) END AS week,
               (SELECT json_build_object('rank', x.rank, 'xp', x.xp) FROM lms.leaderboard_rows x
                 WHERE x.tenant_id = ${U(t)} AND x.board_kind = b.kind AND x.board_id = b.id AND x.period = 'all'
                   AND x.membership_id = me.id) AS "all"
          FROM boards b CROSS JOIN me CROSS JOIN week
          LEFT JOIN lms.leaderboard_state s ON s.tenant_id = ${U(t)} AND s.board_kind = b.kind AND s.board_id = b.id
         ORDER BY b.kind, b.title, b.id LIMIT 50`);
      return r.rows as Row[];
    },
    /** may the caller see this board (enrolled in it, or one of its trainers), what is its version, and where do they stand? */
    async boardHeader(
      tx: Executor,
      t: string,
      userId: string,
      o: { kind: 'batch' | 'program'; boardId: string; period: 'week' | 'all'; now: Date },
    ): Promise<{
      membershipId: string | null;
      exists: boolean;
      enrolled: boolean;
      version: string | null;
      refreshedAt: string | null;
      current: boolean;
      gone: string[];
      myName: string | null;
      me: { rank: number; xp: number } | null;
    }> {
      const board = U(o.boardId);
      const column = o.kind === 'batch' ? sql`batch_id` : sql`program_id`;
      const table = o.kind === 'batch' ? sql`lms.training_batches` : sql`lms.training_programs`;
      const r = await tx.execute(sql`
        WITH ${me(t, userId)}
        SELECT (SELECT id FROM me) AS "membershipId",
               EXISTS (SELECT 1 FROM ${table} x WHERE x.tenant_id = ${U(t)} AND x.id = ${board}) AS "exists",
               EXISTS (SELECT 1 FROM me JOIN lms.batch_learners bl ON bl.tenant_id = ${U(t)} AND bl.membership_id = me.id
                          AND bl.status = 'active' WHERE bl.${column} = ${board})
               OR EXISTS (SELECT 1 FROM me JOIN lms.batch_trainers bt ON bt.tenant_id = ${U(t)} AND bt.membership_id = me.id
                          AND bt.status = 'active' WHERE bt.${column} = ${board}) AS enrolled,
               s.version::text AS version,
               s.refreshed_at::text AS "refreshedAt",
               coalesce(${o.period} = 'all' OR s.week_start >= date_trunc('week',
                 lms.local_day(${ts(o.now)}, lms.tenant_tz(${U(t)}))::timestamp)::date, false) AS current,
               -- who in the (possibly cached) head of the board is no longer an active member: never shown, whatever the cache holds
               ARRAY(SELECT x.membership_id::text FROM lms.leaderboard_rows x
                      CROSS JOIN LATERAL (SELECT 1 FROM lms.tenant_memberships tm
                                           WHERE tm.id = x.membership_id AND tm.tenant_id = x.tenant_id AND tm.status <> 'active'
                                          OFFSET 0) g
                      WHERE x.tenant_id = ${U(t)} AND x.board_kind = ${o.kind} AND x.board_id = ${board} AND x.period = ${o.period}
                        AND x.rank <= ${HEAD_ROWS}) AS gone,
               (SELECT u.display_name FROM me JOIN lms.member_identity u ON u.tenant_id = ${U(t)} AND u.membership_id = me.id) AS "myName",
               (SELECT json_build_object('rank', x.rank, 'xp', x.xp) FROM lms.leaderboard_rows x
                 WHERE x.tenant_id = ${U(t)} AND x.board_kind = ${o.kind} AND x.board_id = ${board} AND x.period = ${o.period}
                   AND x.membership_id = (SELECT id FROM me)) AS me
          FROM (SELECT 1) one
          LEFT JOIN lms.leaderboard_state s ON s.tenant_id = ${U(t)} AND s.board_kind = ${o.kind} AND s.board_id = ${board}`);
      return r.rows[0] as never;
    },
    /** one page by rank. A name leaves the database only for a learner who asked to be named. */
    async boardRows(
      tx: Executor,
      t: string,
      o: {
        kind: 'batch' | 'program';
        boardId: string;
        period: 'week' | 'all';
        after: number;
        limit: number;
      },
    ): Promise<{ rank: number; xp: number; membershipId: string; displayName: string | null }[]> {
      const r = await tx.execute(sql`
        SELECT x.rank, x.xp, x.membership_id AS "membershipId",
               (SELECT u.display_name FROM lms.leaderboard_prefs p
                  JOIN lms.member_identity u ON u.tenant_id = p.tenant_id AND u.membership_id = p.membership_id
                 WHERE p.tenant_id = x.tenant_id AND p.membership_id = x.membership_id AND p.show_name) AS "displayName"
          FROM lms.leaderboard_rows x
         WHERE x.tenant_id = ${U(t)} AND x.board_kind = ${o.kind} AND x.board_id = ${U(o.boardId)} AND x.period = ${o.period}
           AND x.rank > ${o.after}
           AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm
                        WHERE tm.id = x.membership_id AND tm.tenant_id = x.tenant_id AND tm.status = 'active')
         ORDER BY x.rank LIMIT ${o.limit}`);
      return r.rows as never;
    },
    async preference(tx: Executor, t: string, userId: string): Promise<boolean | null> {
      const r = await tx.execute(sql`
        WITH ${me(t, userId)}
        SELECT coalesce(p.show_name, false) AS "showName"
          FROM me LEFT JOIN lms.leaderboard_prefs p ON p.tenant_id = ${U(t)} AND p.membership_id = me.id`);
      const row = r.rows[0] as { showName: boolean } | undefined;
      return row ? row.showName : null;
    },
    /** returns the membership id, or null when the user has no membership here */
    async setPreference(
      tx: Executor,
      t: string,
      userId: string,
      showName: boolean,
      now: Date,
    ): Promise<string | null> {
      const r = await tx.execute(sql`
        INSERT INTO lms.leaderboard_prefs (tenant_id, membership_id, show_name, updated_at)
        SELECT tm.tenant_id, tm.id, ${showName}, ${ts(now)} FROM lms.tenant_memberships tm
         WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)}
        ON CONFLICT (tenant_id, membership_id) DO UPDATE SET show_name = EXCLUDED.show_name, updated_at = EXCLUDED.updated_at
        RETURNING membership_id`);
      return ((r.rows[0] as Row | undefined)?.membership_id as string | undefined) ?? null;
    },

    // ---------------------------------------------------------------- the worker (no tenant context: definer functions)
    async awardTenants(c: Executor, now: Date): Promise<string[]> {
      const r = await c.execute(sql`SELECT tenant_id FROM lms.xp_award_tenants(${ts(now)})`);
      return r.rows.map((x) => String((x as Row).tenant_id));
    },
    async awardRun(
      c: Executor,
      t: string,
      now: Date,
      batch: number,
    ): Promise<{ learners: number; awards: number; due: number }> {
      const r = await c.execute(sql`SELECT lms.xp_award_run(${U(t)}, ${ts(now)}, ${batch}) AS r`);
      return (r.rows[0] as Row).r as never;
    },
    async boardTenants(c: Executor, now: Date): Promise<string[]> {
      const r = await c.execute(sql`SELECT tenant_id FROM lms.leaderboard_tenants(${ts(now)})`);
      return r.rows.map((x) => String((x as Row).tenant_id));
    },
    async boardRun(
      c: Executor,
      t: string,
      now: Date,
      batch: number,
    ): Promise<{ boards: number; remaining: number }> {
      const r = await c.execute(
        sql`SELECT lms.leaderboard_run(${U(t)}, ${ts(now)}, ${batch}) AS r`,
      );
      return (r.rows[0] as Row).r as never;
    },
  };
}
export type RewardsRepository = ReturnType<typeof createRewardsRepository>;
