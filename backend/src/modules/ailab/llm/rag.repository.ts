import { type SQL, sql } from 'drizzle-orm';
import type { Executor } from '../../../db/client';

// SQL only (domain 1, RAG). Every function runs inside db.withTenant.
export type Row = Record<string, unknown>;
const U = (v: string): SQL => sql`${v}::uuid`;
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;

const corpusColumns = sql`
  c.id, c.title, c.description, c.status, c.version, c.updated_at AS "updatedAt",
  (SELECT count(*)::int FROM lms.ailab_documents d WHERE d.tenant_id = c.tenant_id AND d.corpus_id = c.id) AS "documentCount",
  (SELECT count(*)::int FROM lms.ailab_gold_questions g WHERE g.tenant_id = c.tenant_id AND g.corpus_id = c.id) AS "goldCount",
  (SELECT count(*)::int FROM lms.ailab_gold_questions g WHERE g.tenant_id = c.tenant_id AND g.corpus_id = c.id AND g.visible) AS "visibleGoldCount"`;

export function createRagRepository() {
  return {
    async listCorpora(tx: Executor, t: string, includeArchived: boolean): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT ${corpusColumns} FROM lms.ailab_corpora c
         WHERE c.tenant_id = ${U(t)} AND (${includeArchived}::boolean OR c.status = 'active')
         ORDER BY c.title, c.id LIMIT 200`);
      return r.rows as Row[];
    },
    /** serialises writers of one collection: a count read AFTER this lock is current (does not block the readers' key share) */
    async lockCorpus(tx: Executor, t: string, id: string): Promise<void> {
      await tx.execute(
        sql`SELECT 1 FROM lms.ailab_corpora WHERE tenant_id = ${t} AND id = ${id} FOR NO KEY UPDATE`,
      );
    },

    async getCorpus(tx: Executor, t: string, id: string): Promise<Row | null> {
      const r = await tx.execute(
        sql`SELECT ${corpusColumns} FROM lms.ailab_corpora c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)}`,
      );
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async insertCorpus(
      tx: Executor,
      t: string,
      c: { id: string; title: string; description: string; now: Date },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_corpora (tenant_id, id, title, description, created_at, updated_at)
        VALUES (${U(t)}, ${U(c.id)}, ${c.title}, ${c.description}, ${ts(c.now)}, ${ts(c.now)})`);
    },
    async patchCorpus(
      tx: Executor,
      t: string,
      id: string,
      p: {
        title?: string | undefined;
        description?: string | undefined;
        status?: string | undefined;
      },
      now: Date,
    ): Promise<boolean> {
      const r = await tx.execute(sql`
        UPDATE lms.ailab_corpora c SET title = coalesce(${p.title ?? null}::text, c.title),
               description = coalesce(${p.description ?? null}::text, c.description),
               status = coalesce(${p.status ?? null}::text, c.status), updated_at = ${ts(now)}
         WHERE c.tenant_id = ${U(t)} AND c.id = ${U(id)} RETURNING 1`);
      return r.rows.length > 0;
    },

    async documents(tx: Executor, t: string, corpusId: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT d.id, d.title, d.body, d.updated_at AS "updatedAt" FROM lms.ailab_documents d
         WHERE d.tenant_id = ${U(t)} AND d.corpus_id = ${U(corpusId)} ORDER BY d.position, d.id`);
      return r.rows as Row[];
    },
    async insertDocument(
      tx: Executor,
      t: string,
      d: { id: string; corpusId: string; title: string; body: string; now: Date },
    ): Promise<Row> {
      const r = await tx.execute(sql`
        INSERT INTO lms.ailab_documents (tenant_id, id, corpus_id, title, body, position, created_at, updated_at)
        VALUES (${U(t)}, ${U(d.id)}, ${U(d.corpusId)}, ${d.title}, ${d.body},
                (SELECT coalesce(max(x.position), 0) + 1 FROM lms.ailab_documents x WHERE x.tenant_id = ${U(t)} AND x.corpus_id = ${U(d.corpusId)}),
                ${ts(d.now)}, ${ts(d.now)})
        RETURNING id, title, body, updated_at AS "updatedAt"`);
      return r.rows[0] as Row;
    },
    async patchDocument(
      tx: Executor,
      t: string,
      id: string,
      p: { title?: string | undefined; body?: string | undefined },
      now: Date,
    ): Promise<Row | null> {
      const r = await tx.execute(sql`
        UPDATE lms.ailab_documents d SET title = coalesce(${p.title ?? null}::text, d.title),
               body = coalesce(${p.body ?? null}::text, d.body), updated_at = ${ts(now)}
         WHERE d.tenant_id = ${U(t)} AND d.id = ${U(id)} RETURNING d.id, d.title, d.body, d.updated_at AS "updatedAt"`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async deleteDocument(tx: Executor, t: string, id: string): Promise<boolean> {
      const r = await tx.execute(
        sql`DELETE FROM lms.ailab_documents WHERE tenant_id = ${U(t)} AND id = ${U(id)} RETURNING 1`,
      );
      return r.rows.length > 0;
    },

    async gold(tx: Executor, t: string, corpusId: string): Promise<Row[]> {
      const r = await tx.execute(sql`
        SELECT g.id, g.question, g.expected_snippet AS "expectedSnippet", g.visible FROM lms.ailab_gold_questions g
         WHERE g.tenant_id = ${U(t)} AND g.corpus_id = ${U(corpusId)} ORDER BY g.position, g.id`);
      return r.rows as Row[];
    },
    async insertGold(
      tx: Executor,
      t: string,
      g: {
        id: string;
        corpusId: string;
        question: string;
        expectedSnippet: string;
        visible: boolean;
        now: Date;
      },
    ): Promise<Row> {
      const r = await tx.execute(sql`
        INSERT INTO lms.ailab_gold_questions (tenant_id, id, corpus_id, question, expected_snippet, visible, position, created_at, updated_at)
        VALUES (${U(t)}, ${U(g.id)}, ${U(g.corpusId)}, ${g.question}, ${g.expectedSnippet}, ${g.visible},
                (SELECT coalesce(max(x.position), 0) + 1 FROM lms.ailab_gold_questions x WHERE x.tenant_id = ${U(t)} AND x.corpus_id = ${U(g.corpusId)}),
                ${ts(g.now)}, ${ts(g.now)})
        RETURNING id, question, expected_snippet AS "expectedSnippet", visible`);
      return r.rows[0] as Row;
    },
    async patchGold(
      tx: Executor,
      t: string,
      id: string,
      p: {
        question?: string | undefined;
        expectedSnippet?: string | undefined;
        visible?: boolean | undefined;
      },
      now: Date,
    ): Promise<Row | null> {
      const r = await tx.execute(sql`
        UPDATE lms.ailab_gold_questions g SET question = coalesce(${p.question ?? null}::text, g.question),
               expected_snippet = coalesce(${p.expectedSnippet ?? null}::text, g.expected_snippet),
               visible = coalesce(${p.visible ?? null}::boolean, g.visible), updated_at = ${ts(now)}
         WHERE g.tenant_id = ${U(t)} AND g.id = ${U(id)}
        RETURNING g.id, g.question, g.expected_snippet AS "expectedSnippet", g.visible`);
      return (r.rows[0] as Row | undefined) ?? null;
    },
    async deleteGold(tx: Executor, t: string, id: string): Promise<boolean> {
      const r = await tx.execute(
        sql`DELETE FROM lms.ailab_gold_questions WHERE tenant_id = ${U(t)} AND id = ${U(id)} RETURNING 1`,
      );
      return r.rows.length > 0;
    },

    async insertRun(
      tx: Executor,
      t: string,
      r: {
        id: string;
        corpusId: string;
        corpusVersion: number;
        membershipId: string;
        chunkSize: number;
        overlap: number;
        topK: number;
        hits: number;
        total: number;
        details: unknown[];
        now: Date;
      },
    ): Promise<void> {
      await tx.execute(sql`
        INSERT INTO lms.ailab_rag_runs (tenant_id, id, corpus_id, corpus_version, membership_id, chunk_size, overlap, top_k, hits, total, details, created_at)
        VALUES (${U(t)}, ${U(r.id)}, ${U(r.corpusId)}, ${r.corpusVersion}, ${U(r.membershipId)}, ${r.chunkSize}, ${r.overlap}, ${r.topK},
                ${r.hits}, ${r.total}, ${JSON.stringify(r.details)}::jsonb, ${ts(r.now)})`);
    },

    /**
     * Best run per member at the corpus's CURRENT version (a changed gold set makes older runs incomparable). Order: the exact fraction
     * hits / total (numeric division of integers below 1,000: two different fractions never meet), then the smaller topK, then the
     * smaller chunk size, then the earlier run. Names only for a member who asked for them (leaderboard_prefs), through member_identity.
     */
    async leaderboard(
      tx: Executor,
      t: string,
      corpusId: string,
      me: string,
      limit: number,
    ): Promise<{ total: number; top: Row[]; mine: Row | null }> {
      const r = await tx.execute(sql`
        WITH cur AS (SELECT c.version FROM lms.ailab_corpora c WHERE c.tenant_id = ${U(t)} AND c.id = ${U(corpusId)}),
        best AS (
          SELECT DISTINCT ON (x.membership_id) x.membership_id, x.hits, x.total, x.top_k, x.chunk_size, x.created_at, x.id
            FROM lms.ailab_rag_runs x JOIN cur ON cur.version = x.corpus_version
           WHERE x.tenant_id = ${U(t)} AND x.corpus_id = ${U(corpusId)} AND x.total > 0
             AND EXISTS (SELECT 1 FROM lms.tenant_memberships tm WHERE tm.tenant_id = x.tenant_id AND tm.id = x.membership_id AND tm.status = 'active')
           ORDER BY x.membership_id, x.hits::numeric / x.total DESC, x.top_k, x.chunk_size, x.created_at, x.id),
        ranked AS (
          SELECT b.*, row_number() OVER (ORDER BY b.hits::numeric / b.total DESC, b.top_k, b.chunk_size, b.created_at, b.id)::int AS rank
            FROM best b)
        SELECT rk.rank, rk.hits, rk.total AS "of", rk.top_k AS "topK", rk.chunk_size AS "chunkSize", (rk.membership_id = ${U(me)}) AS me,
               (SELECT u.display_name FROM lms.leaderboard_prefs p
                  JOIN lms.member_identity u ON u.tenant_id = p.tenant_id AND u.membership_id = p.membership_id
                 WHERE p.tenant_id = ${U(t)} AND p.membership_id = rk.membership_id AND p.show_name) AS name,
               (SELECT count(*)::int FROM ranked) AS total
          FROM ranked rk WHERE rk.rank <= ${limit} OR rk.membership_id = ${U(me)}
         ORDER BY rk.rank`);
      const rows = r.rows as (Row & { rank: number; me: boolean; total: number })[];
      const total = rows[0] ? rows[0].total : 0;
      return {
        total,
        top: rows.filter((x) => x.rank <= limit),
        mine: rows.find((x) => x.me) ?? null,
      };
    },
  };
}
export type RagRepository = ReturnType<typeof createRagRepository>;
