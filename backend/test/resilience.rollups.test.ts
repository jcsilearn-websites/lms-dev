// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import { loginAs, ok, structure } from './courses-helpers';
import { award, complete, refreshBoards, runJob, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, getTestDatabases, testOwnerPool } from './support';
import { programWithBatch } from './training-helpers';

// Step 15 D: the worker is KILLED half way through the leaderboard job and the program-numbers job. What was committed stays, what was
// not is still due, and the next run ends with exactly the rows a run that was never interrupted would have written.
// "Half way" is made, not hoped for: the test holds the advisory lock of the SECOND scope, waits until PostgreSQL says the worker is
// blocked on it, and then kills the process.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let admin: TestClient;
let e: Exam;
let programId: string;
const children: ChildProcess[] = [];
const N = 6;
const ZERO = '00000000-0000-0000-0000-000000000000';

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  A = await createAuthFixture(owner, 'rr-a');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  e = await exam(owner, t, A, admin, await structure(admin), N);
  const reading = await textItem(e, 'A reading');
  const p = await programWithBatch(admin, e, {
    learners: e.learners.slice(0, 3).map((l) => l.membershipId),
  });
  programId = p.programId;
  const second = ok(
    await admin.post(`/training-programs/${programId}/batches`, {
      requestKey: randomUUID(),
      name: 'Batch 2',
      startDate: '2027-01-10',
    }),
  );
  ok(
    await admin.post(`/training-batches/${second.id}/learners`, {
      membershipIds: e.learners.slice(3).map((l) => l.membershipId),
    }),
  );
  for (let i = 0; i < N; i++) ok(await complete(e, i, reading.id));
  await award(t);
}, 240_000);
afterAll(async () => {
  for (const c of children) c.kill('SIGKILL');
  await t.close();
  await owner.end();
});

function worker(rollup: 'boards' | 'cohorts'): ChildProcess {
  const dbs = getTestDatabases();
  const child = spawn(process.execPath, ['--import', 'tsx', 'test/support/kill-rollup.ts'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_APP_URL: dbs.appUrl,
      DB_SSL: dbs.ssl,
      ROLLUP: rollup,
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  children.push(child);
  return child;
}

async function until<T>(read: () => Promise<T | null>, what: string): Promise<T> {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    const v = await read();
    if (v !== null) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** holds the lock, starts the worker, waits until it is blocked on it, kills it; `then` decides what happens to its backend */
async function killWhileBlocked(
  rollup: 'boards' | 'cohorts',
  lockKey: string,
  backend: 'terminated' | 'left to finish',
): Promise<void> {
  const holder = await owner.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey]);
    const child = worker(rollup);
    const pid = await until(
      async () =>
        (
          await owner.query(
            `SELECT pid FROM pg_stat_activity WHERE application_name = 'lms-kill-rollup'
              AND datname = current_database() AND wait_event_type = 'Lock'`,
          )
        ).rows[0]?.pid ?? null,
      'the worker to be blocked',
    );
    const exited = new Promise((r) => child.once('exit', r));
    child.kill('SIGKILL');
    await exited;
    if (backend === 'terminated') await owner.query('SELECT pg_terminate_backend($1)', [pid]);
    if (backend === 'terminated')
      await until(
        async () =>
          (await owner.query('SELECT 1 FROM pg_stat_activity WHERE pid = $1', [pid])).rowCount === 0
            ? true
            : null,
        'the backend to be gone',
      );
    await holder.query('COMMIT'); // lets go of the lock
    await until(
      async () =>
        (
          await owner.query('SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND state = $2', [
            pid,
            'active',
          ])
        ).rowCount === 0
          ? true
          : null,
      'the backend to be idle or gone',
    );
  } finally {
    await holder.query('ROLLBACK'); // after the COMMIT above this does nothing
    holder.release();
  }
}

// ------------------------------------------------------------------ leaderboards
const boardRows = async () =>
  (
    await owner.query(
      `SELECT board_kind, board_id, period, rank, membership_id, xp FROM lms.leaderboard_rows
        WHERE tenant_id = $1 ORDER BY 1, 2, 3, 4`,
      [A.tenantId],
    )
  ).rows;
const boards = async (): Promise<{ kind: string; id: string }[]> =>
  (
    await owner.query(
      `SELECT DISTINCT board_kind AS kind, board_id AS id FROM lms.leaderboard_marks WHERE tenant_id = $1 ORDER BY 1, 2`,
      [A.tenantId],
    )
  ).rows;
const markAll = async () => {
  for (const table of ['leaderboard_rows', 'leaderboard_state', 'leaderboard_marks'])
    await owner.query(`DELETE FROM lms.${table} WHERE tenant_id = $1`, [A.tenantId]);
  await owner.query(
    `INSERT INTO lms.leaderboard_marks (tenant_id, board_kind, board_id)
     SELECT tenant_id, 'batch', id FROM lms.training_batches WHERE tenant_id = $1
     UNION ALL SELECT tenant_id, 'program', id FROM lms.training_programs WHERE tenant_id = $1`,
    [A.tenantId],
  );
};

describe('the worker is killed during the leaderboard job', () => {
  it.each(['terminated', 'left to finish'] as const)(
    'its database session %s: the next run ends with the same rows, none lost and none twice',
    async (backend) => {
      await markAll();
      await refreshBoards(t);
      const whole = await boardRows();
      // 2 batches of 3 and the program of 6, each with a weekly and an all-time board
      expect(whole).toHaveLength((3 + 3 + 6) * 2);

      await markAll();
      const [first, second, third] = await boards();
      await killWhileBlocked('boards', `board:${A.tenantId}${second!.kind}${second!.id}`, backend);
      const built = new Set((await boardRows()).map((r) => r.board_id));
      expect(built.has(first!.id)).toBe(true);
      expect(built.has(third!.id)).toBe(false);
      // a terminated session rolled its board back; a session left alone committed that one board
      expect(built.has(second!.id)).toBe(backend === 'left to finish');
      expect((await boards()).map((b) => b.id)).toContain(third!.id);

      await refreshBoards(t);
      expect(await boardRows()).toEqual(whole);
      expect(await boards()).toEqual([]);
    },
    90_000,
  );
});

// ------------------------------------------------------------------ program numbers
const numbers = async () =>
  Promise.all(
    [
      `SELECT program_id, batch_id, learners, completed, certificates, xp_total, xp_week, active_week, on_streak
         FROM lms.program_stats WHERE tenant_id = $1 ORDER BY 1, 2`,
      'SELECT * FROM lms.program_item_stats WHERE tenant_id = $1 ORDER BY program_id, batch_id, item_id',
      'SELECT * FROM lms.program_skill_stats WHERE tenant_id = $1 ORDER BY program_id, batch_id, skill_id',
    ].map(async (sql) => (await owner.query(sql, [A.tenantId])).rows),
  );
const dropNumbers = () =>
  owner.query('DELETE FROM lms.program_stats WHERE tenant_id = $1', [A.tenantId]);

describe('the worker is killed during the program-numbers job', () => {
  it.each(['terminated', 'left to finish'] as const)(
    'its database session %s: the next run completes the scopes and counts nobody twice',
    async (backend) => {
      await dropNumbers();
      await runJob(t, 'cohorts.refresh');
      const whole = await numbers();
      expect(whole[0]).toHaveLength(3);
      expect(whole[0]!.find((r) => r.batch_id === ZERO)).toMatchObject({ learners: N });

      await dropNumbers();
      const scopes = (
        await owner.query(
          `SELECT id FROM lms.training_batches WHERE tenant_id = $1 UNION ALL SELECT $2::uuid ORDER BY id`,
          [A.tenantId, ZERO],
        )
      ).rows.map((r) => r.id as string);
      // the order of the run: the whole program (zero id), then the batches
      await killWhileBlocked('cohorts', `pstats:${A.tenantId}${programId}${scopes[1]}`, backend);
      const done = (await numbers())[0]!.map((r) => r.batch_id);
      expect(done).toContain(ZERO);
      expect(done).not.toContain(scopes[2]);
      expect(done.includes(scopes[1])).toBe(backend === 'left to finish');

      await runJob(t, 'cohorts.refresh');
      expect(await numbers()).toEqual(whole);
    },
    90_000,
  );
});
