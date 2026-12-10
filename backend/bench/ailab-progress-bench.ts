import { randomBytes } from 'node:crypto';
import { PgDialect } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../src/config/env';
import { newId } from '../src/core/uuid';
import { createDb } from '../src/db/client';
import { connectionConfig } from '../src/db/connection';
import { runMigrations } from '../src/db/migrate';
import { createAilabProgressRepository } from '../src/modules/ailab';
import { summaryStatement } from '../src/modules/ailab/progress/progress.repository';

// Step 16 part 4b benchmark (docs/benchmarks.md, "Step 16 part 4b"): the lab progress read and the staff summary for ONE college with 5,000 members
// and attempts in all four domains. A SCRATCH database is created, migrated, filled (triggers off), measured WITHOUT statistics and then after ANALYZE,
// and dropped. Localhost only.   pnpm --filter @lms/backend run bench:ailab-progress   (AILAB_PROGRESS_BENCH_MEMBERS, AILAB_PROGRESS_BENCH_RUNS)

const MEMBERS = Number(process.env.AILAB_PROGRESS_BENCH_MEMBERS ?? 5000);
const RUNS = Number(process.env.AILAB_PROGRESS_BENCH_RUNS ?? 9);
const swap = (url: string, name: string): string => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const ms = (n: number) => (Math.round(n * 10) / 10).toString().padStart(9);

async function main(): Promise<void> {
  loadDotEnv();
  const env = parseOwnerEnv();
  const appBase = process.env.DATABASE_APP_URL;
  if (!appBase) throw new Error('DATABASE_APP_URL is required');
  if (!['localhost', '127.0.0.1', '::1'].includes(new URL(env.DATABASE_URL).hostname))
    throw new Error('the benchmark creates a scratch database: localhost only');
  const name = `lms_bench_ap_${randomBytes(3).toString('hex')}`;
  const ownerUrl = swap(env.DATABASE_URL, name);
  const appUrl = swap(appBase, name);
  const admin = new pg.Client(
    connectionConfig(swap(env.DATABASE_URL, 'postgres'), env.DB_SSL, env.DB_SSL_CA),
  );
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  let owner: pg.Client | undefined;
  let db: ReturnType<typeof createDb> | undefined;
  try {
    await runMigrations({
      ownerUrl,
      ssl: env.DB_SSL,
      sslCa: env.DB_SSL_CA,
      appPassword: decodeURIComponent(new URL(appUrl).password),
    });
    const o = new pg.Client(connectionConfig(ownerUrl, env.DB_SSL, env.DB_SSL_CA));
    owner = o;
    await o.connect();
    const q = (sql: string, p: unknown[] = []) => o.query(sql, p);
    const t = newId();
    const adminUser = newId();
    await q(`DO $$ DECLARE r record; BEGIN
               FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'lms' LOOP
                 EXECUTE format('ALTER TABLE lms.%I SET (autovacuum_enabled = false)', r.tablename);
               END LOOP; END $$`);
    await q('BEGIN');
    await q('SET LOCAL session_replication_role = replica');
    await q("INSERT INTO lms.tenants (id, slug, name) VALUES ($1, 'bench-ap', 'Bench')", [t]);
    await q(
      "INSERT INTO lms.users (id, email, display_name) VALUES ($1, 'a@bench.test', 'Admin')",
      [adminUser],
    );
    await q(`INSERT INTO lms.users (id, email, display_name)
             SELECT lms.uuid_v7(), 'l' || g || '@bench.test', 'Learner ' || g FROM generate_series(1, ${MEMBERS}) g`);
    await q(
      `INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role, status)
       SELECT lms.uuid_v7(), $1, u.id, CASE WHEN u.id = $2 THEN 'institution_admin' ELSE 'member' END::lms.membership_role, 'active'
         FROM lms.users u WHERE u.email LIKE '%@bench.test'`,
      [t, adminUser],
    );
    const boss = (
      await q('SELECT id FROM lms.tenant_memberships WHERE tenant_id = $1 AND user_id = $2', [
        t,
        adminUser,
      ])
    ).rows[0].id;
    await q(
      "INSERT INTO lms.tenant_settings (id, tenant_id, key, value) VALUES (lms.uuid_v7(), $1, 'ailab', '{\"enabled\":true}'::jsonb)",
      [t],
    );
    // the lab: one collection with a gold question, six prompt challenges, one data challenge, three security challenges (published)
    const corpus = newId();
    await q(
      "INSERT INTO lms.ailab_corpora (tenant_id, id, title, created_at, updated_at) VALUES ($1, $2, 'C', now(), now())",
      [t, corpus],
    );
    await q(
      "INSERT INTO lms.ailab_gold_questions (tenant_id, id, corpus_id, question, expected_snippet, created_at, updated_at) VALUES ($1, lms.uuid_v7(), $2, 'q', 's', now(), now())",
      [t, corpus],
    );
    await q(
      `INSERT INTO lms.ailab_prompt_challenges (tenant_id, id, kind, title, task_spec, target_tokens, checker, status, created_by, created_at, updated_at)
       SELECT $1, lms.uuid_v7(), 'transform', 'P' || g, 'spec', 100, '{"mode":"exact"}'::jsonb, 'published', $2, now() + g * interval '1 second', now() FROM generate_series(1, 6) g`,
      [t, boss],
    );
    await q(
      `INSERT INTO lms.ailab_data_challenges (tenant_id, id, key, title, status, created_by, created_at, updated_at)
       VALUES ($1, lms.uuid_v7(), 'retail-sales', 'Retail', 'published', $2, now(), now())`,
      [t, boss],
    );
    await q(
      `INSERT INTO lms.ailab_security_challenges (tenant_id, id, key, kind, title, status, created_by, created_at, updated_at)
       SELECT $1, lms.uuid_v7(), k.key, k.kind, k.key, 'published', $2, now(), now()
         FROM (VALUES ('soc-log-analysis','logs'), ('secure-code-review','code_review'), ('offline-ctf','flags')) k(key, kind)`,
      [t, boss],
    );
    // the attempts: every member, with a spread of scores (the same seed-free formula every run)
    await q(
      `INSERT INTO lms.ailab_security_acks (tenant_id, membership_id, rules_version, accepted_at)
       SELECT $1, m.id, 1, now() FROM lms.tenant_memberships m WHERE m.tenant_id = $1`,
      [t],
    );
    await q(
      `INSERT INTO lms.ailab_rag_runs (tenant_id, id, corpus_id, corpus_version, membership_id, chunk_size, overlap, top_k, hits, total, created_at)
       SELECT $1, lms.uuid_v7(), $2, 1, m.id, 500, 50, 3, (abs(hashtext(m.id::text || r)) % 6), 5, now()
         FROM lms.tenant_memberships m, unnest(ARRAY['a','b']) r WHERE m.tenant_id = $1`,
      [t, corpus],
    );
    await q(
      `INSERT INTO lms.ailab_prompt_runs (tenant_id, id, challenge_id, membership_id, request_key, prompt_text, status, passed, total, prompt_tokens_estimate, score, budget_day, created_at, touched_at)
       SELECT $1, lms.uuid_v7(), c.id, m.id, 'k' || r || left(md5(m.id::text || c.id::text), 30), 'demo', 'done', 1, 2, 10, abs(hashtext(m.id::text || c.id::text || r)) % 101, '2027-03-01', now(), now()
         FROM lms.tenant_memberships m, lms.ailab_prompt_challenges c, unnest(ARRAY['a','b','c']) r WHERE m.tenant_id = $1 AND c.tenant_id = $1`,
      [t],
    );
    await q(
      `INSERT INTO lms.ailab_data_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score, definition_version, seed_version, created_at)
       SELECT $1, lms.uuid_v7(), c.id, m.id, 'k' || r || replace(m.id::text, '-', ''), '{}', '[]', 0, 6, abs(hashtext(m.id::text || r)) % 101, 1, 1, now()
         FROM lms.tenant_memberships m, lms.ailab_data_challenges c, unnest(ARRAY['a','b','c']) r WHERE m.tenant_id = $1 AND c.tenant_id = $1`,
      [t],
    );
    await q(
      `INSERT INTO lms.ailab_security_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score, definition_version, seed_version, created_at)
       SELECT $1, lms.uuid_v7(), c.id, m.id, 'k' || r || left(md5(m.id::text || c.id::text), 30), '{}', '[]', 0, 8, abs(hashtext(m.id::text || c.id::text || r)) % 101, 1, 1, now()
         FROM lms.tenant_memberships m, lms.ailab_security_challenges c, unnest(ARRAY['a','b']) r WHERE m.tenant_id = $1 AND c.tenant_id = $1 AND c.kind <> 'flags'`,
      [t],
    );
    await q(
      `INSERT INTO lms.ailab_flag_guesses (tenant_id, challenge_id, membership_id, puzzle_id, wrong_count, solved_at, updated_at)
       SELECT $1, c.id, m.id, 'p' || p, 0, now(), now()
         FROM lms.tenant_memberships m, lms.ailab_security_challenges c, generate_series(1, 4) p
        WHERE m.tenant_id = $1 AND c.tenant_id = $1 AND c.kind = 'flags' AND abs(hashtext(m.id::text || p)) % 3 = 0`,
      [t],
    );
    await q('COMMIT');

    db = createDb({
      url: appUrl,
      ssl: env.DB_SSL,
      sslCa: env.DB_SSL_CA,
      max: 4,
      applicationName: 'bench',
    });
    const database = db;
    const repo = createAilabProgressRepository();
    const me = (
      await q(
        "SELECT user_id FROM lms.tenant_memberships WHERE tenant_id = $1 AND role = 'member' LIMIT 1",
        [t],
      )
    ).rows[0].user_id;
    const measure = async (label: string) => {
      console.log(`\n${label}`);
      for (const [what, fn] of [
        [
          'my progress (one member)',
          () => database.withTenant(t, (tx) => repo.mine(tx, t, me, 1, 4)),
        ],
        [
          'staff summary (all members, all domains)',
          () => database.withTenant(t, (tx) => repo.summary(tx, t, adminUser, 1, 4)),
        ],
      ] as const) {
        await fn();
        const xs: number[] = [];
        for (let i = 0; i < RUNS; i++) {
          const s = performance.now();
          await fn();
          xs.push(performance.now() - s);
        }
        console.log(
          `${what.padEnd(46)} median ${ms(median(xs))} ms   max ${ms(Math.max(...xs))} ms`,
        );
      }
    };
    if (process.env.AILAB_PROGRESS_BENCH_EXPLAIN) {
      const built = new PgDialect().sqlToQuery(summaryStatement(t, adminUser, 1, 4));
      const plan = await q(`EXPLAIN (ANALYZE, BUFFERS) ${built.sql}`, built.params);
      console.log(plan.rows.map((r) => r['QUERY PLAN']).join(String.fromCharCode(10)));
    }
    await measure(`FRESH college, no statistics (${MEMBERS} members)`);
    await q('ANALYZE');
    await measure('after ANALYZE');
  } finally {
    await db?.close().catch(() => {});
    await owner?.end().catch(() => {});
    await admin
      .query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
      .catch((e) => console.error(e));
    await admin.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
