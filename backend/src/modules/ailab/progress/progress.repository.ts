import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../../db/client';

// SQL only (step 16 part 4b, ADR 0036). Computed on read from the attempts: no stored rollup, nothing new to keep in step. ONE statement per
// call. Every aggregate is a plain GROUP BY over an indexed (tenant, challenge, member) range; a challenge's best is taken once per member.

export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const NIL = sql`'00000000-0000-0000-0000-000000000000'::uuid`;

/** the published things a learner can be measured on: one row per challenge; the RAG Lab is ONE entry, present while a collection with a gold question exists */
const PUB = (t: string): SQL => sql`
  pub AS MATERIALIZED (
    SELECT 'llm'::text AS domain, NULL::uuid AS cid, 'RAG Lab'::text AS title, 0 AS ord, NULL::timestamptz AS created_at
     WHERE EXISTS (SELECT 1 FROM lms.ailab_corpora co WHERE co.tenant_id = ${U(t)} AND co.status = 'active'
                     AND EXISTS (SELECT 1 FROM lms.ailab_gold_questions g WHERE g.tenant_id = co.tenant_id AND g.corpus_id = co.id))
    UNION ALL SELECT 'genai', c.id, c.title, 1, c.created_at FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = ${U(t)} AND c.status = 'published'
    UNION ALL SELECT 'data', c.id, c.title, 2, c.created_at FROM lms.ailab_data_challenges c WHERE c.tenant_id = ${U(t)} AND c.status = 'published'
    UNION ALL SELECT 'security', c.id, c.title, 3, c.created_at FROM lms.ailab_security_challenges c WHERE c.tenant_id = ${U(t)} AND c.status = 'published'
  )`;

/**
 * the best score per member and challenge. `m` narrows to one member (the learner's own page) or is empty (the summary). The RAG percentage is
 * rounded ONCE, half up, in integers (200 * hits + total) / (2 * total). A flag challenge scores 100 / puzzles for each solved puzzle. Security
 * attempts count only while the member has accepted the CURRENT rules.
 */
const BESTS = (t: string, rulesVersion: number, puzzles: number, m: SQL | null): SQL => sql`
  bests AS MATERIALIZED (
    SELECT 'llm'::text AS domain, ${NIL} AS cid, r.membership_id AS m, max((200 * r.hits + r.total) / (2 * r.total)) AS best
      FROM lms.ailab_rag_runs r WHERE r.tenant_id = ${U(t)} AND r.total > 0 ${m ? sql`AND r.membership_id = ${m}` : sql``} GROUP BY r.membership_id
    UNION ALL
    SELECT 'genai', r.challenge_id, r.membership_id, max(r.score)
      FROM lms.ailab_prompt_runs r WHERE r.tenant_id = ${U(t)} AND r.status = 'done' AND NOT r.reference ${m ? sql`AND r.membership_id = ${m}` : sql``}
     GROUP BY r.challenge_id, r.membership_id
    UNION ALL
    SELECT 'data', a.challenge_id, a.membership_id, max(a.score)
      FROM lms.ailab_data_attempts a WHERE a.tenant_id = ${U(t)} ${m ? sql`AND a.membership_id = ${m}` : sql``}
     GROUP BY a.challenge_id, a.membership_id
    UNION ALL
    SELECT 'security', x.challenge_id, x.membership_id, x.best FROM (
      SELECT a.challenge_id, a.membership_id, max(a.score) AS best
        FROM lms.ailab_security_attempts a WHERE a.tenant_id = ${U(t)} ${m ? sql`AND a.membership_id = ${m}` : sql``}
       GROUP BY a.challenge_id, a.membership_id) x
      CROSS JOIN LATERAL (SELECT 1 FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = x.membership_id
                             AND k.rules_version = ${rulesVersion} OFFSET 0) ak
    UNION ALL
    SELECT 'security', x.challenge_id, x.membership_id, x.best FROM (
      SELECT g.challenge_id, g.membership_id, least(100, (100 / ${puzzles}::int) * (count(*) FILTER (WHERE g.solved_at IS NOT NULL))::int) AS best
        FROM lms.ailab_flag_guesses g WHERE g.tenant_id = ${U(t)} ${m ? sql`AND g.membership_id = ${m}` : sql``}
       GROUP BY g.challenge_id, g.membership_id) x
      CROSS JOIN LATERAL (SELECT 1 FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = x.membership_id
                             AND k.rules_version = ${rulesVersion} OFFSET 0) ak
  )`;

/** the summary statement as a value: the benchmark EXPLAINs exactly this text */
export const summaryStatement = (
  t: string,
  userId: string,
  rulesVersion: number,
  puzzles: number,
): SQL => sql`
        WITH me AS (SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'),
        ${PUB(t)},
        ${BESTS(t, rulesVersion, puzzles, null)},
        npub AS (SELECT domain, count(*)::int AS n FROM pub GROUP BY domain),
        active AS MATERIALIZED (SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.status = 'active'),
        per AS (
          SELECT b.domain, b.m, count(*)::int AS att, (count(*) FILTER (WHERE b.best >= 60))::int AS n60,
                 (count(*) FILTER (WHERE b.best >= 80))::int AS n80, sum(b.best)::int AS s
            FROM bests b
            JOIN pub p ON p.domain = b.domain AND coalesce(p.cid, ${NIL}) = b.cid
            JOIN active a ON a.id = b.m
           GROUP BY b.domain, b.m
        )
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               (SELECT count(*)::int FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.status = 'active') AS members,
               coalesce((SELECT json_agg(json_build_object('domain', n.domain, 'n', n.n)) FROM npub n), '[]'::json) AS published,
               coalesce((SELECT json_agg(json_build_object('domain', g.domain, 'att', g.att, 'n60', g.n60, 'n80', g.n80, 'sum', g.s, 'members', g.c))
                           FROM (SELECT p.domain, p.att, p.n60, p.n80, p.s, count(*)::int AS c FROM per p GROUP BY 1, 2, 3, 4, 5) g), '[]'::json) AS groups`;

export function createAilabProgressRepository() {
  return {
    /** the learner's own page: the member, the college switch, whether the rules are accepted and one row per published challenge, in ONE statement */
    async mine(
      tx: Executor,
      t: string,
      userId: string,
      rulesVersion: number,
      puzzles: number,
    ): Promise<{ membershipId: string | null; settings: Row; acked: boolean; rows: Row[] }> {
      const r = await tx.execute(sql`
        WITH me AS (SELECT tm.id FROM lms.tenant_memberships tm WHERE tm.tenant_id = ${U(t)} AND tm.user_id = ${U(userId)} AND tm.status = 'active'),
        ${PUB(t)},
        ${BESTS(t, rulesVersion, puzzles, sql`(SELECT id FROM me)`)}
        SELECT (SELECT id FROM me) AS "membershipId", lms.ailab_settings(${U(t)}) AS settings,
               EXISTS (SELECT 1 FROM lms.ailab_security_acks k WHERE k.tenant_id = ${U(t)} AND k.membership_id = (SELECT id FROM me)
                          AND k.rules_version = ${rulesVersion}) AS acked,
               coalesce((SELECT json_agg(json_build_object('domain', p.domain, 'challengeId', p.cid, 'title', p.title, 'best', b.best)
                                         ORDER BY p.ord, p.created_at, p.cid)
                           FROM pub p LEFT JOIN bests b ON b.domain = p.domain AND b.cid = coalesce(p.cid, ${NIL}) AND b.m = (SELECT id FROM me)), '[]'::json) AS rows`);
      return r.rows[0] as never;
    },

    /**
     * the staff summary: per domain the published count and, for every DISTINCT combination (challenges tried, at 60, at 80, mean score), how many
     * active members have it. A few hundred rows at most, whatever the college size; no member is named or identified in them.
     */
    async summary(
      tx: Executor,
      t: string,
      userId: string,
      rulesVersion: number,
      puzzles: number,
    ): Promise<{
      membershipId: string | null;
      settings: Row;
      members: number;
      published: Row[];
      groups: Row[];
    }> {
      const r = await tx.execute(summaryStatement(t, userId, rulesVersion, puzzles));
      return r.rows[0] as never;
    },
  };
}
export type AilabProgressRepository = ReturnType<typeof createAilabProgressRepository>;
