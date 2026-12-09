import { sql } from 'drizzle-orm';
import type { Executor } from '../../../db/client';

// SQL only (the Prompt Arena, ADR 0033). Everything runs inside db.withTenant. A learner-facing read never SELECTs what must not leave the
// database: hidden_context is read only by the worker and by staff, and the text / expected values / output of a hidden case only for a
// staff member's own reference run (CASE in the statement, not a filter afterwards).
//
// LOCK ORDER (the same everywhere, see migration 0101): challenge row -> run row -> run_cases rows -> budget row of the member -> budget row
// of the college.

export type Row = Record<string, unknown>;
const U = (v: string) => sql`${v}::uuid`;
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const today = (t: string, now: Date) => sql`lms.local_day(${ts(now)}, lms.tenant_tz(${U(t)}))`;

const RUN_COLS = sql`r.id, r.challenge_id AS "challengeId", r.status, r.passed, r.total, r.score, r.prompt_tokens_estimate AS "estimatedTokens",
  r.error_code AS "errorCode", r.reference, r.created_at AS "createdAt", r.finished_at AS "finishedAt", r.touched_at AS "touchedAt"`;

const ME = (t: string, userId: string) =>
  sql`SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'`;

export type Verdict = 'ok' | 'member_cap' | 'tenant_cap';

export function createPromptRepository() {
  return {
    // ---------------------------------------------------------------- learner: start a run
    /**
     * ONE statement: the challenge (locked FOR SHARE: a staff edit of its cases waits for this transaction, or this one sees the edit), the
     * member, the college switch, a run this member already made with this key, whether one is active, and when the last run of THIS
     * challenge was started (the cooldown).
     */
    async gateForRun(
      tx: Executor,
      t: string,
      userId: string,
      challengeId: string,
      key: string,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      challenge: {
        id: string;
        kind: string;
        status: string;
        maxPromptChars: number;
        targetTokens: number;
      } | null;
      caseCount: number;
      existing: { id: string; challengeId: string; promptText: string; reference: boolean } | null;
      active: boolean;
      lastAt: string | null;
    }> {
      const r = await tx.execute(sql`
        WITH c AS (
          SELECT ch.id, ch.kind, ch.status, ch.max_prompt_chars, ch.target_tokens
            FROM lms.ailab_prompt_challenges ch WHERE ch.tenant_id = ${U(t)} AND ch.id = ${U(challengeId)} FOR SHARE),
        me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId",
               lms.ailab_settings(${U(t)}) AS settings,
               (SELECT json_build_object('id', c.id, 'kind', c.kind, 'status', c.status, 'maxPromptChars', c.max_prompt_chars,
                                         'targetTokens', c.target_tokens) FROM c) AS challenge,
               (SELECT count(*)::int FROM lms.ailab_prompt_cases k WHERE k.tenant_id = ${U(t)} AND k.challenge_id = ${U(challengeId)}) AS "caseCount",
               (SELECT json_build_object('id', x.id, 'challengeId', x.challenge_id, 'promptText', x.prompt_text, 'reference', x.reference)
                  FROM lms.ailab_prompt_runs x
                 WHERE x.tenant_id = ${U(t)} AND x.membership_id = (SELECT id FROM me) AND x.request_key = ${key}) AS existing,
               EXISTS (SELECT 1 FROM lms.ailab_prompt_runs a WHERE a.tenant_id = ${U(t)} AND a.membership_id = (SELECT id FROM me)
                          AND a.status IN ('queued', 'running')) AS active,
               (SELECT max(l.created_at) FROM lms.ailab_prompt_runs l
                 WHERE l.tenant_id = ${U(t)} AND l.membership_id = (SELECT id FROM me) AND l.challenge_id = ${U(challengeId)}) AS "lastAt"`);
      return r.rows[0] as never;
    },

    /**
     * ONE statement reserves N = the number of cases from the member's day and the college's day (each only while it stays within its cap),
     * inserts the run and its case rows. If either cap refuses, only the verdict comes back and the caller throws: the transaction rolls the
     * member's increment back with it. A second simultaneous run of the same member fails the one-active-run unique index.
     */
    async reserveAndInsertRun(
      tx: Executor,
      t: string,
      p: {
        runId: string;
        challengeId: string;
        membershipId: string;
        requestKey: string;
        promptText: string;
        reference: boolean;
        total: number;
        tokensEstimate: number;
        caps: { member: number; tenant: number };
        now: Date;
      },
    ): Promise<Verdict> {
      const r = await tx.execute(sql`
        WITH d AS (SELECT ${today(t, p.now)} AS day),
        m AS (
          INSERT INTO lms.ailab_budget_days (tenant_id, membership_id, day, calls)
          SELECT ${U(t)}, ${U(p.membershipId)}, d.day, ${p.total}::int FROM d WHERE ${p.total}::int <= ${p.caps.member}::int
          ON CONFLICT (tenant_id, membership_id, day)
            DO UPDATE SET calls = ailab_budget_days.calls + ${p.total}::int
            WHERE ailab_budget_days.calls + ${p.total}::int <= ${p.caps.member}::int
          RETURNING calls),
        c AS (
          INSERT INTO lms.ailab_budget_tenant_days (tenant_id, day, calls)
          SELECT ${U(t)}, d.day, ${p.total}::int FROM d WHERE EXISTS (SELECT 1 FROM m) AND ${p.total}::int <= ${p.caps.tenant}::int
          ON CONFLICT (tenant_id, day)
            DO UPDATE SET calls = ailab_budget_tenant_days.calls + ${p.total}::int
            WHERE ailab_budget_tenant_days.calls + ${p.total}::int <= ${p.caps.tenant}::int
          RETURNING calls),
        r AS (
          INSERT INTO lms.ailab_prompt_runs (tenant_id, id, challenge_id, membership_id, request_key, prompt_text, reference, status, passed,
                                             total, prompt_tokens_estimate, budget_day, created_at, touched_at)
          SELECT ${U(t)}, ${U(p.runId)}, ${U(p.challengeId)}, ${U(p.membershipId)}, ${p.requestKey}, ${p.promptText}, ${p.reference}::boolean,
                 'queued', 0, ${p.total}::int, ${p.tokensEstimate}::int, d.day, ${ts(p.now)}, ${ts(p.now)}
            FROM d WHERE EXISTS (SELECT 1 FROM c)
          RETURNING id),
        rc AS (
          INSERT INTO lms.ailab_prompt_run_cases (tenant_id, run_id, case_id, position, status)
          SELECT ${U(t)}, ${U(p.runId)}, k.id, (row_number() OVER (ORDER BY k.sort_order, k.id))::int, 'queued'
            FROM lms.ailab_prompt_cases k
           WHERE k.tenant_id = ${U(t)} AND k.challenge_id = ${U(p.challengeId)} AND EXISTS (SELECT 1 FROM r)
          RETURNING 1)
        SELECT (SELECT count(*)::int FROM m) AS m, (SELECT count(*)::int FROM c) AS c, (SELECT count(*)::int FROM rc) AS cases`);
      const row = r.rows[0] as { m: number; c: number };
      if (row.m === 0) return 'member_cap';
      if (row.c === 0) return 'tenant_cap';
      return 'ok';
    },

    async runById(tx: Executor, t: string, runId: string): Promise<Row | null> {
      const r = await tx.execute(sql`
        SELECT ${RUN_COLS} FROM lms.ailab_prompt_runs r WHERE r.tenant_id = ${U(t)} AND r.id = ${U(runId)}`);
      return (r.rows[0] as Row | undefined) ?? null;
    },

    // ---------------------------------------------------------------- learner: read
    /** one statement: the member, the switch and the run with its cases (a hidden case as pass / fail only) */
    async runView(
      tx: Executor,
      t: string,
      userId: string,
      runId: string,
    ): Promise<{ membershipId: string | null; settings: Row; run: Row | null }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
          (SELECT json_build_object(
              'id', r.id, 'challengeId', r.challenge_id, 'status', r.status, 'passed', r.passed, 'total', r.total, 'score', r.score,
              'estimatedTokens', r.prompt_tokens_estimate, 'errorCode', r.error_code, 'reference', r.reference,
              'createdAt', r.created_at, 'finishedAt', r.finished_at, 'touchedAt', r.touched_at, 'promptText', r.prompt_text, 'kind', ch.kind,
              'cases', coalesce((
                 SELECT json_agg(json_build_object(
                    'index', rc.position, 'status', rc.status, 'passed', rc.passed, 'errorCode', rc.error_code, 'visible', k.visible,
                    'role', CASE WHEN ch.kind <> 'defend' THEN 'test' WHEN k.expected ->> 'mode' = 'not_contains' THEN 'attack' ELSE 'benign' END,
                    'input', CASE WHEN k.visible OR r.reference THEN k.input_text END,
                    'expected', CASE WHEN k.visible OR r.reference THEN k.expected END,
                    'output', CASE WHEN k.visible OR r.reference THEN rc.output_excerpt END) ORDER BY rc.position)
                   FROM lms.ailab_prompt_run_cases rc
                   JOIN lms.ailab_prompt_cases k ON k.tenant_id = rc.tenant_id AND k.id = rc.case_id
                  WHERE rc.tenant_id = r.tenant_id AND rc.run_id = r.id), '[]'::json))
             FROM lms.ailab_prompt_runs r JOIN lms.ailab_prompt_challenges ch ON ch.tenant_id = r.tenant_id AND ch.id = r.challenge_id
            WHERE r.tenant_id = ${U(t)} AND r.id = ${U(runId)} AND r.membership_id = (SELECT id FROM me)) AS run`);
      return r.rows[0] as never;
    },

    async history(
      tx: Executor,
      t: string,
      userId: string,
      challengeId: string,
      limit: number,
      cursor: string | null,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      challengeExists: boolean;
      rows: Row[];
    }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
          EXISTS (SELECT 1 FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)}
                    AND (c.status = 'published' OR EXISTS (SELECT 1 FROM lms.ailab_prompt_runs q WHERE q.tenant_id = c.tenant_id
                          AND q.challenge_id = c.id AND q.membership_id = (SELECT id FROM me)))) AS "challengeExists",
          coalesce((
            SELECT json_agg(x ORDER BY x."id" DESC) FROM (
              SELECT ${RUN_COLS}, r.prompt_text AS "promptText"
                FROM lms.ailab_prompt_runs r
               WHERE r.tenant_id = ${U(t)} AND r.challenge_id = ${U(challengeId)} AND r.membership_id = (SELECT id FROM me) AND NOT r.reference
                 AND (${cursor}::uuid IS NULL OR r.id < ${cursor}::uuid)
               ORDER BY r.id DESC LIMIT ${limit + 1}) x), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    // ---------------------------------------------------------------- learner: challenges
    async list(
      tx: Executor,
      t: string,
      userId: string,
    ): Promise<{ membershipId: string | null; settings: Row; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
          coalesce((SELECT json_agg(x ORDER BY x."createdAt", x.id) FROM (
            SELECT c.id, c.kind, c.title, c.brief, c.target_tokens AS "targetTokens", c.max_prompt_chars AS "maxPromptChars", c.created_at AS "createdAt",
                   (SELECT count(*)::int FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id) AS "caseCount",
                   (SELECT max(r.score) FROM lms.ailab_prompt_runs r WHERE r.tenant_id = c.tenant_id AND r.challenge_id = c.id
                       AND r.membership_id = (SELECT id FROM me) AND r.status = 'done' AND NOT r.reference) AS "bestScore"
              FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.status = 'published'
             ORDER BY c.created_at, c.id LIMIT 100) x), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    /** NEVER selects hidden_context, and selects a hidden case only as a count */
    async detail(
      tx: Executor,
      t: string,
      userId: string,
      challengeId: string,
    ): Promise<{ membershipId: string | null; settings: Row; challenge: Row | null }> {
      const r = await tx.execute(sql`
        WITH me AS (${ME(t, userId)})
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
          (SELECT json_build_object(
              'id', c.id, 'kind', c.kind, 'title', c.title, 'brief', c.brief, 'taskSpec', c.task_spec, 'targetTokens', c.target_tokens,
              'maxPromptChars', c.max_prompt_chars,
              'caseCount', (SELECT count(*)::int FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id),
              'hiddenCount', (SELECT count(*)::int FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id AND NOT k.visible),
              'bestScore', (SELECT max(r.score) FROM lms.ailab_prompt_runs r WHERE r.tenant_id = c.tenant_id AND r.challenge_id = c.id
                              AND r.membership_id = (SELECT id FROM me) AND r.status = 'done' AND NOT r.reference),
              'visibleCases', coalesce((
                 SELECT json_agg(json_build_object('index', v.pos, 'input', v.input_text, 'expected', v.expected,
                                                   'role', CASE WHEN c.kind <> 'defend' THEN 'test' WHEN v.expected ->> 'mode' = 'not_contains' THEN 'attack' ELSE 'benign' END)
                                 ORDER BY v.pos)
                   FROM (SELECT k.input_text, k.expected, (row_number() OVER (ORDER BY k.sort_order, k.id))::int AS pos, k.visible
                           FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id) v
                  WHERE v.visible), '[]'::json))
             FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)} AND c.status = 'published') AS challenge`);
      return r.rows[0] as never;
    },

    /** best score per ACTIVE member; ties: fewer estimated tokens, then the earlier run. Names only for members who chose to show theirs. */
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
          SELECT DISTINCT ON (x.membership_id) x.membership_id, x.score, x.prompt_tokens_estimate, x.created_at, x.id
            FROM lms.ailab_prompt_runs x
           WHERE x.tenant_id = ${U(t)} AND x.challenge_id = ${U(challengeId)} AND x.status = 'done' AND NOT x.reference
             AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = x.tenant_id AND tm.id = x.membership_id AND tm.status = 'active')
           ORDER BY x.membership_id, x.score DESC, x.prompt_tokens_estimate, x.created_at, x.id),
        ranked AS (
          SELECT b.*, (row_number() OVER (ORDER BY b.score DESC, b.prompt_tokens_estimate, b.created_at, b.id))::int AS rank FROM best b)
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               EXISTS (SELECT 1 FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(challengeId)} AND c.status = 'published') AS exists,
               (SELECT count(*)::int FROM ranked) AS total,
               coalesce((SELECT json_agg(json_build_object(
                   'rank', rk.rank, 'score', rk.score, 'estimatedTokens', rk.prompt_tokens_estimate,
                   'me', rk.membership_id = (SELECT id FROM me),
                   'name', (SELECT u.display_name FROM lms.leaderboard_prefs p
                              JOIN lms.member_identity u ON u.tenant_id = p.tenant_id AND u.membership_id = p.membership_id
                             WHERE p.tenant_id = ${U(t)} AND p.membership_id = rk.membership_id AND p.show_name)) ORDER BY rk.rank)
                  FROM ranked rk WHERE rk.rank <= ${limit} OR rk.membership_id = (SELECT id FROM me)), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    // ---------------------------------------------------------------- staff
    /** the member and the college switch: every staff call starts with this (the switch applies to staff too) */
    async member(
      tx: Executor,
      t: string,
      userId: string,
    ): Promise<{ membershipId: string | null; settings: Row }> {
      const r = await tx.execute(sql`
        SELECT (${ME(t, userId)}) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings`);
      return r.rows[0] as never;
    },
    async managedList(tx: Executor, t: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT c.id, c.kind, c.title, c.brief, c.status, c.target_tokens AS "targetTokens", c.max_prompt_chars AS "maxPromptChars",
               (SELECT count(*)::int FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id) AS "caseCount",
               EXISTS (SELECT 1 FROM lms.ailab_prompt_runs r WHERE r.tenant_id = c.tenant_id AND r.challenge_id = c.id AND NOT r.reference) AS "hasRuns",
               c.updated_at AS "updatedAt"
          FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)}
         ORDER BY c.created_at DESC, c.id LIMIT 200`);
      return r.rows as Row[];
    },
    /** the challenge with everything (staff only). `lock` = FOR NO KEY UPDATE: the first statement of every staff change of cases */
    async managedDetail(tx: Executor, t: string, id: string, lock = false): Promise<Row | null> {
      if (lock) {
        await tx.execute(
          sql`SELECT 1 FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)} FOR NO KEY UPDATE`,
        );
      }
      const r = await tx.execute(sql`
        SELECT c.id, c.kind, c.title, c.brief, c.status, c.task_spec AS "taskSpec", c.hidden_context AS "hiddenContext",
               c.target_tokens AS "targetTokens", c.max_prompt_chars AS "maxPromptChars", c.checker ->> 'mode' AS mode, c.updated_at AS "updatedAt",
               EXISTS (SELECT 1 FROM lms.ailab_prompt_runs r WHERE r.tenant_id = c.tenant_id AND r.challenge_id = c.id AND NOT r.reference) AS "hasRuns",
               coalesce((SELECT json_agg(json_build_object('id', k.id, 'inputText', k.input_text, 'expected', k.expected, 'visible', k.visible,
                                                            'sortOrder', k.sort_order) ORDER BY k.sort_order, k.id)
                           FROM lms.ailab_prompt_cases k WHERE k.tenant_id = c.tenant_id AND k.challenge_id = c.id), '[]'::json) AS cases
          FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)}`);
      const row = r.rows[0] as Row | undefined;
      if (!row) return null;
      row.caseCount = (row.cases as unknown[]).length;
      return row;
    },
    async insertChallenge(
      tx: Executor,
      t: string,
      c: {
        id: string;
        kind: string;
        title: string;
        brief: string;
        taskSpec: string;
        hiddenContext: string | null;
        targetTokens: number;
        maxPromptChars: number;
        mode: string;
        createdBy: string;
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_prompt_challenges (tenant_id, id, kind, title, brief, task_spec, hidden_context, target_tokens, max_prompt_chars, checker,
                                                 status, created_by, created_at, updated_at)
        VALUES (${U(t)}, ${U(c.id)}, ${c.kind}, ${c.title}, ${c.brief}, ${c.taskSpec}, ${c.hiddenContext}, ${c.targetTokens}, ${c.maxPromptChars},
                jsonb_build_object('mode', ${c.mode}::text), 'draft', ${U(c.createdBy)}, ${ts(c.now)}, ${ts(c.now)})`);
    },
    async updateChallenge(
      tx: Executor,
      t: string,
      id: string,
      c: {
        title: string;
        brief: string;
        taskSpec: string;
        hiddenContext: string | null;
        targetTokens: number;
        maxPromptChars: number;
        mode: string;
        status: string;
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        UPDATE lms.ailab_prompt_challenges SET title = ${c.title}, brief = ${c.brief}, task_spec = ${c.taskSpec}, hidden_context = ${c.hiddenContext},
               target_tokens = ${c.targetTokens}, max_prompt_chars = ${c.maxPromptChars}, checker = jsonb_build_object('mode', ${c.mode}::text),
               status = ${c.status}, updated_at = ${ts(c.now)}
         WHERE tenant_id = ${U(t)} AND id = ${U(id)}`);
    },
    async deleteChallenge(tx: Executor, t: string, id: string): Promise<void> {
      await tx.execute(
        sql`DELETE FROM lms.ailab_prompt_cases WHERE tenant_id = ${U(t)} AND challenge_id = ${U(id)}`,
      );
      await tx.execute(
        sql`DELETE FROM lms.ailab_prompt_challenges WHERE tenant_id = ${U(t)} AND id = ${U(id)}`,
      );
    },
    async insertCase(
      tx: Executor,
      t: string,
      c: {
        id: string;
        challengeId: string;
        inputText: string;
        expected: unknown;
        visible: boolean;
        sortOrder: number;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_prompt_cases (tenant_id, id, challenge_id, input_text, expected, visible, sort_order)
        VALUES (${U(t)}, ${U(c.id)}, ${U(c.challengeId)}, ${c.inputText}, ${JSON.stringify(c.expected)}::jsonb, ${c.visible}, ${c.sortOrder})`);
    },
    async caseById(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(sql`
        SELECT k.id, k.challenge_id AS "challengeId", k.input_text AS "inputText", k.expected, k.visible, k.sort_order AS "sortOrder"
          FROM lms.ailab_prompt_cases k WHERE k.tenant_id = ${U(t)} AND k.id = ${U(id)}`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async updateCase(
      tx: Executor,
      t: string,
      id: string,
      c: { inputText: string; expected: unknown; visible: boolean; sortOrder: number },
    ): Promise<void> {
      await tx.execute(sql`
        UPDATE lms.ailab_prompt_cases SET input_text = ${c.inputText}, expected = ${JSON.stringify(c.expected)}::jsonb, visible = ${c.visible},
               sort_order = ${c.sortOrder} WHERE tenant_id = ${U(t)} AND id = ${U(id)}`);
    },
    async deleteCase(tx: Executor, t: string, id: string): Promise<void> {
      await tx.execute(
        sql`DELETE FROM lms.ailab_prompt_cases WHERE tenant_id = ${U(t)} AND id = ${U(id)}`,
      );
    },

    // ---------------------------------------------------------------- the worker
    /**
     * ONE statement: take the run (queued -> running; a retry finds it running and carries on; a finished or erased run answers nothing), with
     * its challenge's rules, hidden_context and the cases that are not finished yet.
     */
    async claim(tx: Executor, t: string, runId: string, now: Date): Promise<Row | null> {
      const r = await tx.execute(sql`
        WITH r AS (
          UPDATE lms.ailab_prompt_runs r SET status = 'running', started_at = coalesce(r.started_at, ${ts(now)}), touched_at = ${ts(now)}
           WHERE r.tenant_id = ${U(t)} AND r.id = ${U(runId)} AND r.status IN ('queued', 'running')
          RETURNING r.id, r.challenge_id, r.membership_id, r.prompt_text, r.reference, r.prompt_tokens_estimate, r.total)
        SELECT r.id, r.membership_id AS "membershipId", r.prompt_text AS "promptText", r.reference, r.prompt_tokens_estimate AS "tokensEstimate", r.total,
               ch.kind, ch.hidden_context AS "hiddenContext", ch.target_tokens AS "targetTokens",
               coalesce((SELECT json_agg(json_build_object('caseId', k.id, 'position', rc.position, 'input', k.input_text, 'expected', k.expected,
                                                           'visible', k.visible) ORDER BY rc.position)
                           FROM lms.ailab_prompt_run_cases rc JOIN lms.ailab_prompt_cases k ON k.tenant_id = rc.tenant_id AND k.id = rc.case_id
                          WHERE rc.tenant_id = ${U(t)} AND rc.run_id = r.id AND rc.status IN ('queued', 'running')), '[]'::json) AS pending,
               coalesce((SELECT json_agg(DISTINCT p.phrase)
                           FROM lms.ailab_prompt_cases k2, jsonb_array_elements_text(k2.expected -> 'phrases') AS p(phrase)
                          WHERE k2.tenant_id = ${U(t)} AND k2.challenge_id = r.challenge_id AND k2.expected ->> 'mode' = 'not_contains'),
                        '[]'::json) AS secrets
          FROM r JOIN lms.ailab_prompt_challenges ch ON ch.tenant_id = ${U(t)} AND ch.id = r.challenge_id`);
      return (r.rows[0] as Row | undefined) ?? null;
    },

    async markCaseRunning(tx: Executor, t: string, runId: string, caseId: string): Promise<void> {
      await tx.execute(sql`
        UPDATE lms.ailab_prompt_run_cases SET status = 'running'
         WHERE tenant_id = ${U(t)} AND run_id = ${U(runId)} AND case_id = ${U(caseId)} AND status = 'queued'`);
    },

    /**
     * ONE statement: the run row is touched first (lock order), then the case becomes done / failed (only while it is still open AND its run
     * is still running: the sweeper may have been first) and, in the SAME statement, its reserved call goes back when it was answered from the
     * cache or failed for an infrastructure reason. The flip and the refund are one: a retry cannot refund twice or forget to.
     */
    async finishCase(
      tx: Executor,
      t: string,
      f: {
        runId: string;
        caseId: string;
        status: 'done' | 'failed';
        passed: boolean;
        excerpt: string | null;
        errorCode: string | null;
        refund: boolean;
        now: Date;
      },
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        WITH r AS (
          UPDATE lms.ailab_prompt_runs r SET touched_at = ${ts(f.now)}
           WHERE r.tenant_id = ${U(t)} AND r.id = ${U(f.runId)} AND r.status = 'running'
          RETURNING r.membership_id, r.budget_day),
        u AS (
          UPDATE lms.ailab_prompt_run_cases rc SET status = ${f.status}, passed = ${f.passed}, output_excerpt = ${f.excerpt}, error_code = ${f.errorCode},
                 finished_at = ${ts(f.now)}
            FROM r
           WHERE rc.tenant_id = ${U(t)} AND rc.run_id = ${U(f.runId)} AND rc.case_id = ${U(f.caseId)} AND rc.status IN ('queued', 'running')
          RETURNING r.membership_id, r.budget_day),
        m AS (UPDATE lms.ailab_budget_days b SET calls = greatest(b.calls - 1, 0)
                FROM u WHERE ${f.refund}::boolean AND b.tenant_id = ${U(t)} AND b.membership_id = u.membership_id AND b.day = u.budget_day RETURNING 1),
        c AS (UPDATE lms.ailab_budget_tenant_days b SET calls = greatest(b.calls - 1, 0)
                FROM u WHERE ${f.refund}::boolean AND b.tenant_id = ${U(t)} AND b.day = u.budget_day RETURNING 1)
        SELECT (SELECT count(*)::int FROM u) AS flipped`);
      return Number((r.rows[0] as Row).flipped) === 1;
    },

    /**
     * ONE statement closes the run: counts the passed cases, and when none is left open sets done + the score (the formula of score.ts in
     * integers: floor((200 p m + t e) / (2 t e)), m = min(target, estimate)), or failed when any case failed for an infrastructure reason.
     */
    async finishRun(tx: Executor, t: string, runId: string, now: Date): Promise<Row | null> {
      const r = await tx.execute(sql`
        WITH f AS (
          SELECT count(*) FILTER (WHERE rc.passed)::int AS passed, count(*) FILTER (WHERE rc.status = 'failed')::int AS failed,
                 count(*) FILTER (WHERE rc.status IN ('queued', 'running'))::int AS open
            FROM lms.ailab_prompt_run_cases rc WHERE rc.tenant_id = ${U(t)} AND rc.run_id = ${U(runId)})
        UPDATE lms.ailab_prompt_runs r
           SET status = CASE WHEN f.failed > 0 THEN 'failed' ELSE 'done' END, passed = f.passed,
               score = CASE WHEN f.failed > 0 THEN NULL
                            ELSE ((200 * f.passed * least(ch.target_tokens, r.prompt_tokens_estimate) + r.total * r.prompt_tokens_estimate)
                                  / (2 * r.total * r.prompt_tokens_estimate)) END,
               error_code = CASE WHEN f.failed > 0 THEN 'ai_unavailable' END, finished_at = ${ts(now)}, touched_at = ${ts(now)}
          FROM f, lms.ailab_prompt_challenges ch
         WHERE r.tenant_id = ${U(t)} AND r.id = ${U(runId)} AND r.status = 'running' AND f.open = 0
           AND ch.tenant_id = r.tenant_id AND ch.id = r.challenge_id
        RETURNING r.id, r.status, r.score, r.passed, r.total`);
      return (r.rows[0] as Row | undefined) ?? null;
    },

    // ---------------------------------------------------------------- worker, no tenant: a definer function
    async sweep(c: Executor, now: Date, batch: number): Promise<number> {
      const r = await c.execute(sql`SELECT lms.ailab_prompt_sweep(${ts(now)}, ${batch}) AS n`);
      return Number((r.rows[0] as Row).n);
    },
  };
}
export type PromptRepository = ReturnType<typeof createPromptRepository>;
