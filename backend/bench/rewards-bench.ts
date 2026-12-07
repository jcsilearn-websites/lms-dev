import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../src/config/env';
import { newId } from '../src/core/uuid';
import { createDb } from '../src/db/client';
import { connectionConfig } from '../src/db/connection';
import { runMigrations } from '../src/db/migrate';
import { createCohortsRepository } from '../src/modules/cohorts';
import { createRecommendationsRepository } from '../src/modules/recommendations';
import { createRewardsRepository } from '../src/modules/rewards';

// Step 15 C benchmark (docs/benchmarks.md, "Step 15 C"): one college, one training program of two batches, 5,000 learners, 500,000 XP
// ledger rows. A SCRATCH database is created, migrated, filled (triggers off), measured first WITHOUT statistics and then after ANALYZE,
// and dropped. Localhost only.
//   pnpm --filter @lms/backend run bench:rewards       (REWARDS_BENCH_LEARNERS, REWARDS_BENCH_LEDGER, REWARDS_BENCH_RUNS)

const LEARNERS = Number(process.env.REWARDS_BENCH_LEARNERS ?? 5000);
const LEDGER = Number(process.env.REWARDS_BENCH_LEDGER ?? 500_000);
const RUNS = Number(process.env.REWARDS_BENCH_RUNS ?? 9);
const PER = Math.ceil(LEDGER / LEARNERS);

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
  const name = `lms_bench_rw_${randomBytes(3).toString('hex')}`;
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
    const courseId = newId();
    const programId = newId();
    const batches = [newId(), newId()];
    const offerings = [newId(), newId(), newId(), newId()];

    // no statistics may appear on their own while the fresh state is measured
    await q(`DO $$ DECLARE r record; BEGIN
               FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'lms' LOOP
                 EXECUTE format('ALTER TABLE lms.%I SET (autovacuum_enabled = false)', r.tablename);
               END LOOP; END $$`);
    const g0 = performance.now();
    await q('BEGIN');
    await q('SET LOCAL session_replication_role = replica');
    await q("INSERT INTO lms.tenants (id, slug, name) VALUES ($1, 'bench-rw', 'Bench')", [t]);
    await q(
      "INSERT INTO lms.users (id, email, display_name) VALUES ($1, 'a@bench.test', 'Admin')",
      [adminUser],
    );
    await q(`INSERT INTO lms.users (id, email, display_name)
             SELECT lms.uuid_v7(), 'l' || g || '@bench.test', 'Learner ' || g FROM generate_series(1, ${LEARNERS}) g`);
    await q(
      `INSERT INTO lms.tenant_memberships (id, tenant_id, user_id, role, status)
       SELECT lms.uuid_v7(), $1, u.id, CASE WHEN u.id = $2 THEN 'institution_admin' ELSE 'member' END::lms.membership_role, 'active'
         FROM lms.users u WHERE u.email LIKE '%@bench.test'`,
      [t, adminUser],
    );
    const yearId = newId();
    const termId = newId();
    await q(
      "INSERT INTO lms.academic_years (id, tenant_id, label, start_date, end_date) VALUES ($1, $2, 'B', '2026-06-01', '2027-05-31')",
      [yearId, t],
    );
    await q(
      "INSERT INTO lms.terms (id, tenant_id, academic_year_id, name, start_date, end_date) VALUES ($1, $2, $3, 'T', '2026-06-01', '2027-05-30')",
      [termId, t, yearId],
    );
    await q(
      "INSERT INTO lms.courses (id, tenant_id, code, title) VALUES ($1, $2, 'BENCH', 'Bench')",
      [courseId, t],
    );
    await q(
      `INSERT INTO lms.training_programs (id, tenant_id, code, title, request_key, created_by, status)
       VALUES ($1, $2, 'BENCH', 'Employability', gen_random_uuid(), $3, 'active')`,
      [programId, t, adminUser],
    );
    for (const [i, batch] of batches.entries())
      await q(
        `INSERT INTO lms.training_batches (id, tenant_id, program_id, name, start_date, request_key, created_by)
         VALUES ($1, $2, $3, $4, '2026-06-01', gen_random_uuid(), $5)`,
        [batch, t, programId, `Batch ${i + 1}`, adminUser],
      );
    await q(
      `INSERT INTO lms.batch_learners (tenant_id, batch_id, program_id, membership_id)
       SELECT $1, CASE WHEN row_number() OVER (ORDER BY m.id) % 2 = 0 THEN $2::uuid ELSE $3::uuid END, $4, m.id
         FROM lms.tenant_memberships m WHERE m.tenant_id = $1 AND m.role = 'member'`,
      [t, batches[0], batches[1], programId],
    );
    await q(
      `INSERT INTO lms.skills (id, tenant_id, key, name) SELECT lms.uuid_v7(), $1, 'skill_' || g, 'Skill ' || g FROM generate_series(1, 6) g`,
      [t],
    );
    await q(
      `INSERT INTO lms.program_skills (tenant_id, program_id, skill_id, min_percent)
       SELECT $1, $2, s.id, 60 FROM lms.skills s WHERE s.tenant_id = $1`,
      [t, programId],
    );
    for (const [i, offeringId] of offerings.entries()) {
      const moduleId = newId();
      const stage = newId();
      await q(
        "INSERT INTO lms.course_offerings (id, tenant_id, course_id, term_id, status, label) VALUES ($1, $2, $3, $4, 'published', $5)",
        [offeringId, t, courseId, termId, `Q${i + 1}`],
      );
      await q(
        "INSERT INTO lms.content_modules (id, tenant_id, offering_id, title, position, published) VALUES ($1, $2, $3, 'M', 'a', true)",
        [moduleId, t, offeringId],
      );
      await q(
        `INSERT INTO lms.course_participants (id, tenant_id, offering_id, membership_id, participation, source)
         SELECT lms.uuid_v7(), m.tenant_id, $2, m.id, 'learner'::lms.participation_type, 'manual'
           FROM lms.tenant_memberships m WHERE m.tenant_id = $1 AND m.role = 'member'`,
        [t, offeringId],
      );
      await q(
        `INSERT INTO lms.content_items (id, tenant_id, offering_id, module_id, kind, title, position, published, required, body, completion)
         SELECT lms.uuid_v7(), $1, $2, $3, 'text', 'Lesson ' || g, lpad(g::text, 3, '0') || 'x', true, true, '{"type":"doc","content":[]}'::jsonb, 'manual'
           FROM generate_series(1, 25) g`,
        [t, offeringId, moduleId],
      );
      await q(
        'INSERT INTO lms.training_stages (id, tenant_id, program_id, position, title) VALUES ($1, $2, $3, $4, $5)',
        [stage, t, programId, i + 1, `Quarter ${i + 1}`],
      );
      await q(
        'INSERT INTO lms.stage_offerings (tenant_id, program_id, stage_id, offering_id) VALUES ($1, $2, $3, $4)',
        [t, programId, stage, offeringId],
      );
    }
    await q(
      `INSERT INTO lms.skill_tags (tenant_id, skill_id, target_kind, target_id, weight)
       SELECT $1, (SELECT array_agg(s.id ORDER BY s.key) FROM lms.skills s WHERE s.tenant_id = $1)[1 + (row_number() OVER (ORDER BY i.id)) % 6],
              'content_item', i.id, 1
         FROM lms.content_items i WHERE i.tenant_id = $1`,
      [t],
    );
    await q(
      `INSERT INTO lms.learner_skill_scores (tenant_id, program_id, membership_id, skill_id, num, den, evidence, computed_at)
       SELECT $1, $2, bl.membership_id, s.id, (random() * 10)::numeric(6, 2), 10, 3, now()
         FROM lms.batch_learners bl JOIN lms.skills s ON s.tenant_id = bl.tenant_id WHERE bl.tenant_id = $1`,
      [t, programId],
    );
    // the ledger: PER rows a learner, spread over the last 100 days and the four offerings
    await q(
      `INSERT INTO lms.xp_ledger (tenant_id, id, membership_id, source_type, source_id, offering_id, points, occurred_at, local_day, awarded_at)
       SELECT $1, lms.uuid_v7(), m.id, 'item', gen_random_uuid(), ($2::uuid[])[1 + (g % 4)], 10, x.at, lms.local_day(x.at, 'Asia/Kolkata'), x.at
         FROM lms.tenant_memberships m
        CROSS JOIN generate_series(1, ${PER}) g
        CROSS JOIN LATERAL (SELECT now() - make_interval(days => g % 100, mins => (random() * 600)::int) AS at) x
        WHERE m.tenant_id = $1 AND m.role = 'member'`,
      [t, offerings],
    );
    await q('COMMIT');
    const members = (
      await q(
        `SELECT m.id, m.user_id FROM lms.tenant_memberships m WHERE m.tenant_id = $1 AND m.role = 'member' ORDER BY m.id`,
        [t],
      )
    ).rows as { id: string; user_id: string }[];
    const rows = Number((await q('SELECT count(*) AS n FROM lms.xp_ledger')).rows[0].n);
    console.log(
      `loaded ${members.length} learners, ${rows} ledger rows in ${Math.round(performance.now() - g0)} ms`,
    );

    db = createDb({
      url: appUrl,
      ssl: env.DB_SSL,
      sslCa: env.DB_SSL_CA,
      max: 4,
      applicationName: 'bench',
    });
    const database = db;
    const rewards = createRewardsRepository();
    const recs = createRecommendationsRepository();
    const cohorts = createCohortsRepository();
    const me = members[0] as { id: string; user_id: string };

    const time = async (label: string, fn: () => Promise<unknown>, runs = RUNS) => {
      const xs: number[] = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        await fn();
        xs.push(performance.now() - t0);
      }
      console.log(
        `${label.padEnd(62)} median ${ms(median(xs))} ms  max ${ms(Math.max(...xs))} ms  (n=${runs})`,
      );
    };
    const worker = <T>(fn: Parameters<typeof database.withoutTenant<T>>[0]) =>
      database.withoutTenant(fn);

    // derived numbers of everybody from the ledger (the rebuild command)
    const r0 = performance.now();
    await q('SELECT lms.reward_rebuild($1, now())', [t]);
    console.log(
      `${'rebuild: totals, streaks, badges of every learner'.padEnd(62)} ${ms(performance.now() - r0)} ms`,
    );

    let n = 0;
    const events = async (count: number) => {
      await q(
        `INSERT INTO lms.xp_events (tenant_id, membership_id, source_type, source_id, offering_id, occurred_at, not_before)
         SELECT $1, x.m, 'item', gen_random_uuid(), $3, now(), now() FROM unnest($2::uuid[]) AS x(m)`,
        [t, members.slice(n, n + count).map((m) => m.id), offerings[0]],
      );
      n = (n + count) % (members.length - count);
    };
    const measure = async (state: string) => {
      console.log(`--- ${state}`);
      await time('award path: one learner, one completion', async () => {
        await events(1);
        await worker((c) => rewards.awardRun(c, t, new Date(), 200));
      });
      await time(
        'award path: a batch of 200 learners (one call)',
        async () => {
          await events(200);
          await worker((c) => rewards.awardRun(c, t, new Date(), 200));
        },
        3,
      );
      await q('DELETE FROM lms.leaderboard_marks');
      await q(
        `INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id) VALUES ($1, 'program', $2)`,
        [t, programId],
      );
      const b0 = performance.now();
      await worker((c) => rewards.boardRun(c, t, new Date(), 1));
      console.log(
        `${`board rebuild: the program (${members.length} learners)`.padEnd(62)} ${ms(performance.now() - b0)} ms`,
      );
      await q(
        `INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id) VALUES ($1, 'batch', $2)`,
        [t, batches[0]],
      );
      const b1 = performance.now();
      await worker((c) => rewards.boardRun(c, t, new Date(), 1));
      console.log(
        `${`board rebuild: one batch (${members.length / 2} learners)`.padEnd(62)} ${ms(performance.now() - b1)} ms`,
      );
      const board = { kind: 'program' as const, boardId: programId, period: 'all' as const };
      await time('board read: access + own position', () =>
        database.withTenant(t, (tx) =>
          rewards.boardHeader(tx, t, me.user_id, { ...board, now: new Date() }),
        ),
      );
      await time('board read: first 101 rows (what the cache holds)', () =>
        database.withTenant(t, (tx) =>
          rewards.boardRows(tx, t, { ...board, after: 0, limit: 101 }),
        ),
      );
      await time('board read: 50 rows after rank 2,500 (keyset)', () =>
        database.withTenant(t, (tx) =>
          rewards.boardRows(tx, t, { ...board, after: 2500, limit: 51 }),
        ),
      );
      await time('my rewards', () =>
        database.withTenant(t, (tx) => rewards.myRewards(tx, t, me.user_id, new Date())),
      );
      await time('recommendations: gaps, items, programs (not cached)', () =>
        database.withTenant(t, (tx) => recs.compute(tx, t, programId, me.id, new Date())),
      );
      await q('DELETE FROM lms.program_stats');
      const p0 = performance.now();
      await worker((c) => cohorts.run(c, t, new Date(), 900, 20));
      console.log(
        `${'program numbers: the program and both batches'.padEnd(62)} ${ms(performance.now() - p0)} ms`,
      );
      await time('program numbers: read', () =>
        database.withTenant(t, (tx) =>
          cohorts.read(tx, t, { programId, userId: adminUser, wholeCollege: true, minimum: 5 }),
        ),
      );
    };
    await measure('FRESH college, no statistics');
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
