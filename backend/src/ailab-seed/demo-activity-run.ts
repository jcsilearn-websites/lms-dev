import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../config/env';
import { connectionConfig } from '../db/connection';
import { assertDemoTarget } from '../demo/guard';
import { type DemoActivitySummary, seedDemoActivity } from './demo-activity';

/** `--demo-activity`: the guard of demo:seed (never production, this machine's database, a `demo-` slug), then the synthetic rows. */
export async function runDemoActivity(
  slug: string,
  log: (m: string) => void,
): Promise<DemoActivitySummary> {
  loadDotEnv();
  const env = parseOwnerEnv();
  assertDemoTarget(slug, [env.DATABASE_URL]);
  const client = new pg.Client(connectionConfig(env.DATABASE_URL, env.DB_SSL, env.DB_SSL_CA));
  await client.connect();
  try {
    return await seedDemoActivity(client, { slug, log });
  } finally {
    await client.end();
  }
}
