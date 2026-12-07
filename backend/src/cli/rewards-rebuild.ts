import type pg from 'pg';

// Owner command (ADR 0030):
//   pnpm rewards:rebuild --slug <college>     (or --all)
// Computes every XP total, streak and badge again from the append-only ledger. It writes no ledger row and removes no badge: running it
// twice gives the same numbers. Use it after a badge rule changed (to award it to those who already qualify) or after a repair.

export async function rebuildRewards(
  client: pg.ClientBase,
  slug: string | null,
  now: Date = new Date(),
): Promise<{ colleges: number; learners: number }> {
  const colleges = await client.query<{ id: string }>(
    'SELECT id FROM lms.tenants WHERE $1::text IS NULL OR slug = $1 ORDER BY id',
    [slug],
  );
  let learners = 0;
  // one transaction per college (each statement commits by itself)
  for (const c of colleges.rows) {
    const r = await client.query<{ n: number }>('SELECT lms.reward_rebuild($1, $2) AS n', [
      c.id,
      now,
    ]);
    learners += Number(r.rows[0]?.n ?? 0);
  }
  return { colleges: colleges.rows.length, learners };
}

async function main(): Promise<void> {
  const { loadDotEnv, parseOwnerEnv } = await import('../config/env');
  const { connectionConfig } = await import('../db/connection');
  const { default: driver } = await import('pg');
  loadDotEnv();
  const env = parseOwnerEnv();
  const at = process.argv.indexOf('--slug');
  const slug = at === -1 ? null : (process.argv[at + 1] ?? '');
  if (slug === null && !process.argv.includes('--all'))
    throw new Error('give --slug <college> or --all');
  const client = new driver.Client(connectionConfig(env.DATABASE_URL, env.DB_SSL, env.DB_SSL_CA));
  await client.connect();
  try {
    const result = await rebuildRewards(client, slug);
    if (result.colleges === 0) throw new Error('no such college');
    console.log(`rebuilt ${result.learners} learner(s) in ${result.colleges} college(s)`);
  } finally {
    await client.end().catch(() => {});
  }
}

// run only as a script (the tests import the function)
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/cli/rewards-rebuild.ts')) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : 'failed');
    process.exit(1);
  });
}
