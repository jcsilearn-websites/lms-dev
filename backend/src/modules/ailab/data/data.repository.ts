import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../../db/client';

// SQL only (step 16 part 3). Every statement runs inside db.withTenant. The cap and the idempotency of an attempt are ONE statement
// (recordAttempt): see the comment there.

export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;
const ME = (t: string, userId: string) =>
  sql`SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'`;

export interface AttemptRow {
  id: string;
  correct: number;
  total: number;
  score: number;
  results: { id: string; correct: boolean }[];
  createdAt: Date | string;
}

export function createDataRepository() {
  return {
    /**
     * ONE statement: the member, the college switch, the challenge, this member's counter, best score and whether they ever scored 100,
     * and (optionally) their latest attempts. Every learner read starts with it.
     */
    async context(
      tx: Executor,
      t: string,
      userId: string,
      challengeId: string,
      withAttempts: boolean,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      challenge: {
        id: string;
        key: string;
        title: string;
        brief: string;
        status: string;
        attemptsCap: number;
      } | null;
      used: number;
      bestScore: number | null;
      perfect: boolean;
      attempts: AttemptRow[];
    }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               (SELECT json_build_object('id', c.id, 'key', c.key, 'title', c.title, 'brief', c.brief, 'status', c.status, 'attemptsCap', c.attempts_cap)
                  FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}) AS challenge,
               coalesce((SELECT k.used FROM lms.ailab_data_attempt_counters k
                          WHERE k.tenant_id = ${U(t)} AND k.challenge_id = ${U(challengeId)} AND k.membership_id = (SELECT id FROM me)), 0) AS used,
               (SELECT max(a.score) FROM lms.ailab_data_attempts a
                 WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = (SELECT id FROM me)) AS "bestScore",
               coalesce((SELECT bool_or(a.score = 100) FROM lms.ailab_data_attempts a
                 WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = (SELECT id FROM me)), false) AS perfect,
               CASE WHEN ${withAttempts} THEN coalesce((SELECT json_agg(x ORDER BY x."createdAt" DESC, x.id DESC) FROM (
                      SELECT a.id, a.correct, a.total, a.score, a.results, a.created_at AS "createdAt"
                        FROM lms.ailab_data_attempts a
                       WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = (SELECT id FROM me)
                       ORDER BY a.created_at DESC, a.id DESC LIMIT 50) x), '[]'::json) ELSE '[]'::json END AS attempts`);
      const row = r.rows[0] as Row;
      return {
        membershipId: (row.membershipId as string | null) ?? null,
        settings: row.settings as Row,
        challenge: (row.challenge as never) ?? null,
        used: Number(row.used),
        bestScore: row.bestScore === null ? null : Number(row.bestScore),
        perfect: row.perfect === true,
        attempts: row.attempts as AttemptRow[],
      };
    },

    /** the published challenges with this member's counter and best score */
    async list(
      tx: Executor,
      t: string,
      userId: string,
    ): Promise<{ membershipId: string | null; settings: Row; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               coalesce((SELECT json_agg(json_build_object('id', c.id, 'key', c.key, 'title', c.title, 'attemptsCap', c.attempts_cap,
                           'used', coalesce(k.used, 0), 'bestScore', (SELECT max(a.score) FROM lms.ailab_data_attempts a
                              WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id AND a.membership_id = (SELECT id FROM me))) ORDER BY c.created_at, c.id)
                       FROM lms.ailab_data_challenges c
                       LEFT JOIN lms.ailab_data_attempt_counters k ON k.tenant_id = c.tenant_id AND k.challenge_id = c.id AND k.membership_id = (SELECT id FROM me)
                      WHERE c.tenant_id = ${U(t)} AND c.status = 'published'), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    /**
     * THE ATTEMPT, ONE STATEMENT. A repeated requestKey returns the attempt already recorded and charges nothing. Otherwise the counter is
     * raised by `INSERT ... ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < attempts_cap`: its row lock serialises the attempts of
     * one member and challenge, the WHERE is re-evaluated on the locked row, so 20 simultaneous attempts record exactly `attempts_cap`
     * and the rest get no row back (exhausted). The attempt row is inserted only from the counter's RETURNING, so a refused attempt
     * writes nothing. Two simultaneous requests with the SAME key both pass the "existing" check (one snapshot): the second hits the
     * unique key, the whole statement rolls back (counter included) and the service asks again.
     */
    async recordAttempt(
      tx: Executor,
      t: string,
      a: {
        id: string;
        challengeId: string;
        membershipId: string;
        requestKey: string;
        answers: Record<string, string>;
        results: { id: string; correct: boolean }[];
        correct: number;
        total: number;
        score: number;
        definitionVersion: number;
        seedVersion: number;
        now: Date;
      },
    ): Promise<{
      outcome: 'recorded' | 'existing' | 'exhausted';
      attempt: AttemptRow | null;
      used: number | null;
    }> {
      const r = await tx.execute(sql`
        WITH existing AS (
          SELECT x.id, x.correct, x.total, x.score, x.results, x.created_at FROM lms.ailab_data_attempts x
           WHERE x.tenant_id = ${U(t)} AND x.membership_id = ${U(a.membershipId)} AND x.request_key = ${a.requestKey}),
        ch AS (
          SELECT c.attempts_cap FROM lms.ailab_data_challenges c
           WHERE c.tenant_id = ${U(t)} AND c.id = ${U(a.challengeId)} AND c.status = 'published'),
        bump AS (
          INSERT INTO lms.ailab_data_attempt_counters AS k (tenant_id, challenge_id, membership_id, used)
          SELECT ${U(t)}, ${U(a.challengeId)}, ${U(a.membershipId)}, 1 FROM ch WHERE NOT EXISTS (SELECT 1 FROM existing)
          ON CONFLICT (tenant_id, challenge_id, membership_id)
          DO UPDATE SET used = k.used + 1 WHERE k.used < (SELECT attempts_cap FROM ch)
          RETURNING k.used),
        ins AS (
          INSERT INTO lms.ailab_data_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score,
                                               definition_version, seed_version, created_at)
          SELECT ${U(t)}, ${U(a.id)}, ${U(a.challengeId)}, ${U(a.membershipId)}, ${a.requestKey}, ${JSON.stringify(a.answers)}::jsonb,
                 ${JSON.stringify(a.results)}::jsonb, ${a.correct}, ${a.total}, ${a.score}, ${a.definitionVersion}, ${a.seedVersion}, ${ts(a.now)}
            FROM bump
          RETURNING id, correct, total, score, results, created_at)
        SELECT 'existing' AS outcome, e.id, e.correct, e.total, e.score, e.results, e.created_at AS "createdAt", NULL::int AS used FROM existing e
        UNION ALL
        SELECT 'recorded', i.id, i.correct, i.total, i.score, i.results, i.created_at, (SELECT used FROM bump) FROM ins i`);
      const row = r.rows[0] as Row | undefined;
      if (!row) return { outcome: 'exhausted', attempt: null, used: null };
      return {
        outcome: row.outcome as 'recorded' | 'existing',
        attempt: {
          id: row.id as string,
          correct: Number(row.correct),
          total: Number(row.total),
          score: Number(row.score),
          results: row.results as AttemptRow['results'],
          createdAt: row.createdAt as Date,
        },
        used: row.used === null ? null : Number(row.used),
      };
    },

    /** best score per member, then fewer attempts, then the earlier best attempt; names only for members who chose to show theirs */
    async leaderboard(
      tx: Executor,
      t: string,
      userId: string,
      challengeId: string,
      limit: number,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      exists: boolean;
      total: number;
      rows: Row[];
    }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)}),
        best AS (
          SELECT DISTINCT ON (x.membership_id) x.membership_id, x.score, x.created_at, x.id,
                 (SELECT count(*)::int FROM lms.ailab_data_attempts y
                   WHERE y.tenant_id = x.tenant_id AND y.challenge_id = x.challenge_id AND y.membership_id = x.membership_id) AS attempts
            FROM lms.ailab_data_attempts x
           WHERE x.tenant_id = ${U(t)} AND x.challenge_id = ${U(challengeId)}
             AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = x.tenant_id AND tm.id = x.membership_id AND tm.status = 'active')
           ORDER BY x.membership_id, x.score DESC, x.created_at, x.id),
        ranked AS (
          SELECT b.*, (row_number() OVER (ORDER BY b.score DESC, b.attempts, b.created_at, b.id))::int AS rank FROM best b)
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               EXISTS (SELECT 1 FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)} AND c.status = 'published') AS exists,
               (SELECT count(*)::int FROM ranked) AS total,
               coalesce((SELECT json_agg(json_build_object(
                   'rank', rk.rank, 'score', rk.score, 'attempts', rk.attempts, 'me', rk.membership_id = (SELECT id FROM me),
                   'name', (SELECT u.display_name FROM lms.leaderboard_prefs p
                              JOIN lms.member_identity u ON u.tenant_id = p.tenant_id AND u.membership_id = p.membership_id
                             WHERE p.tenant_id = ${U(t)} AND p.membership_id = rk.membership_id AND p.show_name)) ORDER BY rk.rank)
                  FROM ranked rk WHERE rk.rank <= ${limit} OR rk.membership_id = (SELECT id FROM me)), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    // ---------------------------------------------------------------- staff
    async member(
      tx: Executor,
      t: string,
      userId: string,
    ): Promise<{ membershipId: string | null; settings: Row }> {
      const r = await tx.execute(
        sql`SELECT (${ME(t, userId)}) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings`,
      );
      return r.rows[0] as never;
    },
    async managedList(tx: Executor, t: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT c.id, c.key, c.title, c.brief, c.status, c.attempts_cap AS "attemptsCap", c.updated_at AS "updatedAt",
               (SELECT count(*)::int FROM lms.ailab_data_attempts a WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id) AS attempts
          FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} ORDER BY c.created_at, c.id`);
      return r.rows as Row[];
    },
    async managedOne(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`
        SELECT c.id, c.key, c.title, c.brief, c.status, c.attempts_cap AS "attemptsCap", c.updated_at AS "updatedAt",
               (SELECT count(*)::int FROM lms.ailab_data_attempts a WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id) AS attempts
          FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)}`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async insertChallenge(
      tx: Executor,
      t: string,
      c: { id: string; key: string; title: string; brief: string; createdBy: string; now: Date },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_data_challenges (tenant_id, id, key, title, brief, status, attempts_cap, created_by, created_at, updated_at)
        VALUES (${U(t)}, ${U(c.id)}, ${c.key}, ${c.title}, ${c.brief}, 'draft', 5, ${U(c.createdBy)}, ${ts(c.now)}, ${ts(c.now)})`);
    },
    async updateChallenge(
      tx: Executor,
      t: string,
      id: string,
      c: { title: string; brief: string; attemptsCap: number; status: string; now: Date },
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        UPDATE lms.ailab_data_challenges SET title = ${c.title}, brief = ${c.brief}, attempts_cap = ${c.attemptsCap}, status = ${c.status},
               updated_at = ${ts(c.now)} WHERE tenant_id = ${U(t)} AND id = ${U(id)} RETURNING id`);
      return r.rows.length === 1;
    },
    /** staff verifying ONE member: the challenge, the member (any status: history stays) and their latest attempt */
    async keyContext(
      tx: Executor,
      t: string,
      challengeId: string,
      memberId: string,
    ): Promise<{ key: string | null; memberName: string | null; latest: Row | null }> {
      const r = await tx.execute(sql`
        SELECT (SELECT c.key FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}) AS key,
               (SELECT u.display_name FROM lms.member_identity u WHERE u.tenant_id = ${U(t)} AND u.membership_id = ${U(memberId)}) AS "memberName",
               (SELECT json_build_object('answers', a.answers, 'score', a.score, 'createdAt', a.created_at)
                  FROM lms.ailab_data_attempts a
                 WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = ${U(memberId)}
                 ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latest`);
      return r.rows[0] as never;
    },
  };
}
export type DataRepository = ReturnType<typeof createDataRepository>;
