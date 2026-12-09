import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../../db/client';

// SQL only (step 16 part 4, ADR 0035). Every statement runs inside db.withTenant. The attempt cap is ONE statement (recordAttempt, the same
// pattern as part 3); a flag guess is ONE statement (recordGuess): the row lock of its upsert serialises the guesses of one member and puzzle.

export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;
const ME = (t: string, userId: string) =>
  sql`SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'`;
/** the member, the college switch and whether the member accepted THE CURRENT rules: the head of every learner statement */
const HEAD = (t: string, rulesVersion: number): SQL => sql`
  (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
  EXISTS (SELECT 1 FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = (SELECT id FROM me)
             AND k.rules_version = ${rulesVersion}) AS acked`;

export interface AttemptRow {
  id: string;
  correct: number;
  total: number;
  score: number;
  results: { id: string; correct: boolean }[];
  createdAt: Date | string;
}
export interface GuessRow {
  puzzleId: string;
  wrongCount: number;
  lockedUntil: string | null;
  solvedAt: string | null;
}
export interface Head {
  membershipId: string | null;
  settings: Row;
  acked: boolean;
}

export function createSecurityRepository() {
  return {
    /** the rules: the member, the switch and when (if) the current version was accepted */
    async rules(
      tx: Executor,
      t: string,
      userId: string,
      version: number,
    ): Promise<Head & { acceptedAt: Date | string | null }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT ${HEAD(t, version)},
               (SELECT k.accepted_at FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = (SELECT id FROM me)
                   AND k.rules_version = ${version}) AS "acceptedAt"`);
      return r.rows[0] as never;
    },
    /** idempotent: the first acceptance is recorded, a repeat changes nothing; says whether THIS call recorded it */
    async accept(
      tx: Executor,
      t: string,
      membershipId: string,
      version: number,
      now: Date,
    ): Promise<{ acceptedAt: Date | string; recorded: boolean }> {
      const r = await tx.execute(sql`
        WITH ins AS (
          INSERT INTO lms.ailab_security_acks (tenant_id, membership_id, rules_version, accepted_at)
          VALUES (${U(t)}, ${U(membershipId)}, ${version}, ${ts(now)})
          ON CONFLICT (tenant_id, membership_id, rules_version) DO NOTHING
          RETURNING accepted_at)
        SELECT coalesce((SELECT accepted_at FROM ins),
                        (SELECT k.accepted_at FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = ${U(membershipId)}
                            AND k.rules_version = ${version})) AS "acceptedAt",
               EXISTS (SELECT 1 FROM ins) AS recorded`);
      return r.rows[0] as never;
    },

    /**
     * ONE statement for every learner read of one challenge: the head, the challenge, this member's counter, the best score, the results of
     * their attempts (for "perfect" and for the explanations) and their flag guesses. A published challenge only is judged by the service.
     */
    async context(
      tx: Executor,
      t: string,
      userId: string,
      version: number,
      challengeId: string,
      withAttempts: boolean,
    ): Promise<
      Head & {
        challenge: {
          id: string;
          key: string;
          kind: string;
          title: string;
          brief: string;
          status: string;
          attemptsCap: number;
        } | null;
        used: number;
        bestScore: number | null;
        attempts: AttemptRow[];
        guesses: GuessRow[];
      }
    > {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT ${HEAD(t, version)},
               (SELECT json_build_object('id', c.id, 'key', c.key, 'kind', c.kind, 'title', c.title, 'brief', c.brief, 'status', c.status, 'attemptsCap', c.attempts_cap)
                  FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}) AS challenge,
               coalesce((SELECT k.used FROM lms.ailab_security_attempt_counters k
                          WHERE k.tenant_id = ${U(t)} AND k.challenge_id = ${U(challengeId)} AND k.membership_id = (SELECT id FROM me)), 0) AS used,
               (SELECT max(a.score) FROM lms.ailab_security_attempts a
                 WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = (SELECT id FROM me)) AS "bestScore",
               coalesce((SELECT json_agg(x ORDER BY x."createdAt" DESC, x.id DESC) FROM (
                      SELECT a.id, a.correct, a.total, a.score, a.results, a.created_at AS "createdAt"
                        FROM lms.ailab_security_attempts a
                       WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = (SELECT id FROM me) AND ${withAttempts}
                       ORDER BY a.created_at DESC, a.id DESC LIMIT 50) x), '[]'::json) AS attempts,
               coalesce((SELECT json_agg(json_build_object('puzzleId', g.puzzle_id, 'wrongCount', g.wrong_count, 'lockedUntil', g.locked_until, 'solvedAt', g.solved_at))
                           FROM lms.ailab_flag_guesses g
                          WHERE g.tenant_id = ${U(t)} AND g.challenge_id = ${U(challengeId)} AND g.membership_id = (SELECT id FROM me)), '[]'::json) AS guesses`);
      const row = r.rows[0] as Row;
      return {
        membershipId: (row.membershipId as string | null) ?? null,
        settings: row.settings as Row,
        acked: row.acked === true,
        challenge: (row.challenge as never) ?? null,
        used: Number(row.used),
        bestScore: row.bestScore === null ? null : Number(row.bestScore),
        attempts: row.attempts as AttemptRow[],
        guesses: row.guesses as GuessRow[],
      };
    },

    /** the published challenges with this member's counter and best score (flags: 25 points a solved puzzle) */
    async list(
      tx: Executor,
      t: string,
      userId: string,
      version: number,
    ): Promise<Head & { rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT ${HEAD(t, version)},
               coalesce((SELECT json_agg(json_build_object('id', c.id, 'key', c.key, 'kind', c.kind, 'title', c.title, 'attemptsCap', c.attempts_cap,
                           'used', coalesce(k.used, 0),
                           'bestScore', CASE WHEN c.kind = 'flags'
                                  THEN (SELECT nullif(count(g.solved_at), 0) * 25 FROM lms.ailab_flag_guesses g
                                         WHERE g.tenant_id = c.tenant_id AND g.challenge_id = c.id AND g.membership_id = (SELECT id FROM me))
                                  ELSE (SELECT max(a.score) FROM lms.ailab_security_attempts a
                                         WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id AND a.membership_id = (SELECT id FROM me)) END)
                           ORDER BY c.created_at, c.id)
                       FROM lms.ailab_security_challenges c
                       LEFT JOIN lms.ailab_security_attempt_counters k ON k.tenant_id = c.tenant_id AND k.challenge_id = c.id AND k.membership_id = (SELECT id FROM me)
                      WHERE c.tenant_id = ${U(t)} AND c.status = 'published'), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    /**
     * THE ATTEMPT, ONE STATEMENT (see part 3's data.repository.ts for the full reasoning): a repeated requestKey returns the attempt already
     * recorded; otherwise the counter is raised by `ON CONFLICT DO UPDATE SET used = used + 1 WHERE used < attempts_cap`, whose row lock
     * serialises one member's attempts, and the attempt row is inserted only from the counter's RETURNING.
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
          SELECT x.id, x.correct, x.total, x.score, x.results, x.created_at FROM lms.ailab_security_attempts x
           WHERE x.tenant_id = ${U(t)} AND x.membership_id = ${U(a.membershipId)} AND x.request_key = ${a.requestKey}),
        ch AS (
          SELECT c.attempts_cap FROM lms.ailab_security_challenges c
           WHERE c.tenant_id = ${U(t)} AND c.id = ${U(a.challengeId)} AND c.status = 'published'),
        bump AS (
          INSERT INTO lms.ailab_security_attempt_counters AS k (tenant_id, challenge_id, membership_id, used)
          SELECT ${U(t)}, ${U(a.challengeId)}, ${U(a.membershipId)}, 1 FROM ch WHERE NOT EXISTS (SELECT 1 FROM existing)
          ON CONFLICT (tenant_id, challenge_id, membership_id)
          DO UPDATE SET used = k.used + 1 WHERE k.used < (SELECT attempts_cap FROM ch)
          RETURNING k.used),
        ins AS (
          INSERT INTO lms.ailab_security_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score,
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

    /**
     * A FLAG GUESS, ONE STATEMENT. The application has already compared the guess with the recomputed flag in constant time (`ok`). The upsert
     * applies only while the puzzle is not solved and not locked (its WHERE is re-evaluated on the LOCKED row, so 25 simultaneous wrong guesses
     * count exactly `limit` and every later one gets no row back). The `limit`-th wrong guess sets the lock and starts the count again.
     * No row back means "solved already" or "locked": the caller reads the state.
     */
    async recordGuess(
      tx: Executor,
      t: string,
      g: {
        challengeId: string;
        membershipId: string;
        puzzleId: string;
        ok: boolean;
        limit: number;
        lockMinutes: number;
        now: Date;
      },
    ): Promise<GuessRow | null> {
      const lockTo = new Date(g.now.getTime() + g.lockMinutes * 60_000);
      const r = await tx.execute(sql`
        INSERT INTO lms.ailab_flag_guesses AS f (tenant_id, challenge_id, membership_id, puzzle_id, wrong_count, locked_until, solved_at, updated_at)
        VALUES (${U(t)}, ${U(g.challengeId)}, ${U(g.membershipId)}, ${g.puzzleId},
                CASE WHEN ${g.ok} THEN 0 WHEN 1 >= ${g.limit} THEN 0 ELSE 1 END,
                CASE WHEN NOT ${g.ok} AND 1 >= ${g.limit} THEN ${ts(lockTo)} END,
                CASE WHEN ${g.ok} THEN ${ts(g.now)} END, ${ts(g.now)})
        ON CONFLICT (tenant_id, challenge_id, membership_id, puzzle_id) DO UPDATE SET
          wrong_count = CASE WHEN ${g.ok} THEN f.wrong_count WHEN f.wrong_count + 1 >= ${g.limit} THEN 0 ELSE f.wrong_count + 1 END,
          locked_until = CASE WHEN NOT ${g.ok} AND f.wrong_count + 1 >= ${g.limit} THEN ${ts(lockTo)} ELSE f.locked_until END,
          solved_at = CASE WHEN ${g.ok} THEN ${ts(g.now)} ELSE f.solved_at END,
          updated_at = ${ts(g.now)}
         WHERE f.solved_at IS NULL AND (f.locked_until IS NULL OR f.locked_until <= ${ts(g.now)})
        RETURNING f.puzzle_id AS "puzzleId", f.wrong_count AS "wrongCount", f.locked_until AS "lockedUntil", f.solved_at AS "solvedAt"`);
      return (r.rows[0] as GuessRow | undefined) ?? null;
    },
    async guessState(
      tx: Executor,
      t: string,
      challengeId: string,
      membershipId: string,
      puzzleId: string,
    ): Promise<GuessRow | null> {
      const r = await tx.execute(sql`
        SELECT g.puzzle_id AS "puzzleId", g.wrong_count AS "wrongCount", g.locked_until AS "lockedUntil", g.solved_at AS "solvedAt"
          FROM lms.ailab_flag_guesses g
         WHERE g.tenant_id = ${U(t)} AND g.challenge_id = ${U(challengeId)} AND g.membership_id = ${U(membershipId)} AND g.puzzle_id = ${puzzleId}`);
      return (r.rows[0] as GuessRow | undefined) ?? null;
    },

    /**
     * best score per member, then fewer attempts, then the earlier best attempt; names only for members who chose to show theirs.
     * Flags have no attempts: the score is 25 per solved puzzle, the tie-break the earlier last solve, `attempts` is 0.
     */
    async leaderboard(
      tx: Executor,
      t: string,
      userId: string,
      version: number,
      challengeId: string,
      limit: number,
      perPuzzle: number,
    ): Promise<Head & { exists: boolean; total: number; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)}),
        ch AS (SELECT c.kind FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)} AND c.status = 'published'),
        best AS (
          SELECT DISTINCT ON (x.membership_id) x.membership_id, x.score, x.created_at,
                 (SELECT count(*)::int FROM lms.ailab_security_attempts y
                   WHERE y.tenant_id = x.tenant_id AND y.challenge_id = x.challenge_id AND y.membership_id = x.membership_id) AS attempts
            FROM lms.ailab_security_attempts x
           WHERE x.tenant_id = ${U(t)} AND x.challenge_id = ${U(challengeId)} AND (SELECT kind FROM ch) IS DISTINCT FROM 'flags'
             AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = x.tenant_id AND tm.id = x.membership_id AND tm.status = 'active')
           ORDER BY x.membership_id, x.score DESC, x.created_at, x.id),
        solved AS (
          SELECT g.membership_id, (count(g.solved_at) * ${perPuzzle})::int AS score, max(g.solved_at) AS created_at, 0 AS attempts
            FROM lms.ailab_flag_guesses g
           WHERE g.tenant_id = ${U(t)} AND g.challenge_id = ${U(challengeId)} AND (SELECT kind FROM ch) = 'flags'
             AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = g.tenant_id AND tm.id = g.membership_id AND tm.status = 'active')
           GROUP BY g.membership_id HAVING count(g.solved_at) > 0),
        everyone AS (SELECT * FROM best UNION ALL SELECT * FROM solved),
        ranked AS (
          SELECT e.*, (row_number() OVER (ORDER BY e.score DESC, e.attempts, e.created_at, e.membership_id))::int AS rank FROM everyone e)
        SELECT ${HEAD(t, version)},
               EXISTS (SELECT 1 FROM ch) AS exists,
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
        SELECT c.id, c.key, c.kind, c.title, c.brief, c.status, c.attempts_cap AS "attemptsCap", c.updated_at AS "updatedAt",
               ((SELECT count(*)::int FROM lms.ailab_security_attempts a WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id)
              + (SELECT count(*)::int FROM lms.ailab_flag_guesses g WHERE g.tenant_id = c.tenant_id AND g.challenge_id = c.id AND g.solved_at IS NOT NULL)) AS attempts
          FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} ORDER BY c.created_at, c.id`);
      return r.rows as Row[];
    },
    async managedOne(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`
        SELECT c.id, c.key, c.kind, c.title, c.brief, c.status, c.attempts_cap AS "attemptsCap", c.updated_at AS "updatedAt",
               ((SELECT count(*)::int FROM lms.ailab_security_attempts a WHERE a.tenant_id = c.tenant_id AND a.challenge_id = c.id)
              + (SELECT count(*)::int FROM lms.ailab_flag_guesses g WHERE g.tenant_id = c.tenant_id AND g.challenge_id = c.id AND g.solved_at IS NOT NULL)) AS attempts
          FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)}`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async insertChallenge(
      tx: Executor,
      t: string,
      c: {
        id: string;
        key: string;
        kind: string;
        title: string;
        brief: string;
        createdBy: string;
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_security_challenges (tenant_id, id, key, kind, title, brief, status, attempts_cap, created_by, created_at, updated_at)
        VALUES (${U(t)}, ${U(c.id)}, ${c.key}, ${c.kind}, ${c.title}, ${c.brief}, 'draft', 5, ${U(c.createdBy)}, ${ts(c.now)}, ${ts(c.now)})`);
    },
    async updateChallenge(
      tx: Executor,
      t: string,
      id: string,
      c: { title: string; brief: string; attemptsCap: number; status: string; now: Date },
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        UPDATE lms.ailab_security_challenges SET title = ${c.title}, brief = ${c.brief}, attempts_cap = ${c.attemptsCap}, status = ${c.status},
               updated_at = ${ts(c.now)} WHERE tenant_id = ${U(t)} AND id = ${U(id)} RETURNING id`);
      return r.rows.length === 1;
    },
    /** staff verifying ONE member: the challenge, the member (any status: history stays) and their latest attempt */
    async keyContext(
      tx: Executor,
      t: string,
      challengeId: string,
      memberId: string,
    ): Promise<{
      key: string | null;
      kind: string | null;
      memberName: string | null;
      latest: Row | null;
    }> {
      const r = await tx.execute(sql`
        SELECT (SELECT c.key FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}) AS key,
               (SELECT c.kind FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}) AS kind,
               (SELECT u.display_name FROM lms.member_identity u WHERE u.tenant_id = ${U(t)} AND u.membership_id = ${U(memberId)}) AS "memberName",
               (SELECT json_build_object('answers', a.answers, 'score', a.score, 'createdAt', a.created_at)
                  FROM lms.ailab_security_attempts a
                 WHERE a.tenant_id = ${U(t)} AND a.challenge_id = ${U(challengeId)} AND a.membership_id = ${U(memberId)}
                 ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latest`);
      return r.rows[0] as never;
    },
  };
}
export type SecurityRepository = ReturnType<typeof createSecurityRepository>;
