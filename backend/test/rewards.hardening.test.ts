// biome-ignore-all lint/style/noNonNullAssertion: test fixtures: the arrays hold what the setup just created
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCOUNT_ROLE_PERMISSIONS, PARTICIPATION_PERMISSIONS } from '../src/core/authz/roles';
import type { RequestContext } from '../src/core/context';
import { newId } from '../src/core/uuid';
import { makeApp, type TestApp } from './app';
import { type Exam, exam } from './assessments-helpers';
import type { TestClient } from './client';
import {
  type Json,
  loginAs,
  ok,
  type Person,
  person,
  type Structure,
  structure,
} from './courses-helpers';
import { award, complete, event, refreshBoards, runJob, textItem } from './rewards-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';
import { defaultSkills, programWithBatch, quiz } from './training-helpers';

// Step 15 D: the database itself keeps Part C inside its college; a member who is no longer active disappears from boards, program
// numbers and recommendations when they are read; the rules of XP stay in the administrator's hands.

interface College {
  fixture: AuthFixture;
  admin: TestClient;
  e: Exam;
  p: { programId: string; batchId: string };
  skillId: string;
  itemId: string;
}

let owner: pg.Pool;
let t: TestApp;
let A: College;
let B: College;
let trainer: Person;

const N = 7;

async function college(slug: string, learners: number): Promise<College> {
  const fixture = await createAuthFixture(owner, slug);
  const admin = await loginAs(t, fixture.host, fixture.adminEmail);
  const st: Structure = await structure(admin);
  const e = await exam(owner, t, fixture, admin, st, learners);
  const skills = await defaultSkills(admin);
  const skillId = skills.communication!.id as string;
  const test = await quiz(e, [
    { stem: 'Placement one', options: ['right', 'wrong'], correct: 0, points: 1 },
  ]);
  ok(
    await admin.put('/skill-tags', {
      targetKind: 'question',
      targetId: test.questions[0]!.id,
      tags: [{ skillId, weight: 1 }],
    }),
  );
  const p = await programWithBatch(admin, e, {
    learners: e.learners.map((l) => l.membershipId),
    skills: [{ skillId, levels: [{ name: 'Beginner', minPercent: 0 }] }],
  });
  ok(await admin.put(`/training-programs/${p.programId}/placement`, { itemId: test.item.id }));
  const reading = await textItem(e, 'A reading');
  for (let i = 0; i < learners; i++) {
    await test.take(i, ['wrong']);
    ok(await complete(e, i, reading.id));
  }
  return { fixture, admin, e, p, skillId, itemId: reading.id as string };
}

beforeAll(async () => {
  owner = testOwnerPool(6);
  t = makeApp({
    logLevel: 'error',
    env: { TENANT_CACHE_TTL_MS: '3600000', RATE_LIMIT_MAX: '1000000' },
  });
  await t.app.ready();
  A = await college('rh-a', N);
  B = await college('rh-b', 1);
  trainer = await person(owner, t, A.fixture, 'Tara Trainer');
  ok(
    await A.admin.post(`/training-batches/${A.p.batchId}/trainers`, {
      membershipId: trainer.membershipId,
      participation: 'instructor',
    }),
  );
  // learner i earns more the smaller i is: a fixed order on the boards
  for (let i = 0; i < N; i++)
    for (let k = 0; k < N - i; k++)
      await event(owner, {
        tenantId: A.fixture.tenantId,
        membershipId: A.e.learners[i]!.membershipId,
        offeringId: A.e.offeringId,
        at: new Date().toISOString(),
      });
  await award(t);
  await t.app.modules.skills.service.refreshTenant(A.fixture.tenantId);
  await refreshBoards(t);
  await runJob(t, 'cohorts.refresh');
}, 240_000);
afterAll(async () => {
  await t.close();
  await owner.end();
});

// ------------------------------------------------------------------------------------------------ tenant keys

type Row = Record<string, unknown>;
const insert = async (c: pg.PoolClient, table: string, row: Row) => {
  const keys = Object.keys(row);
  await c.query(
    `INSERT INTO lms.${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    keys.map((k) => row[k]),
  );
};

/** in a transaction that is always rolled back: null when the insert is accepted, else the constraint that refused it */
async function refusedBy(table: string, row: Row, before: string[] = []): Promise<string | null> {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    for (const sql of before) await c.query(sql);
    await insert(c, table, row);
    return null;
  } catch (err) {
    const e = err as { code?: string; constraint?: string };
    if (e.code !== '23503') throw err;
    return e.constraint ?? 'unknown';
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}

const ZERO = '00000000-0000-0000-0000-000000000000';
const NOW = '2027-03-01T10:00:00Z';

type Case = { name: string; table: string; constraint: string; row: (x: College) => Row };
// `x` is the college the REFERENCE points into; the row itself always belongs to college A.
const ledgerRow = (over: Row): Row => ({
  tenant_id: A.fixture.tenantId,
  id: newId(),
  membership_id: A.e.learners[0]!.membershipId,
  source_type: 'item',
  source_id: randomUUID(),
  points: 1,
  occurred_at: NOW,
  local_day: '2027-03-01',
  awarded_at: NOW,
  ...over,
});
const eventRow = (over: Row): Row => ({
  tenant_id: A.fixture.tenantId,
  membership_id: A.e.learners[0]!.membershipId,
  source_type: 'item',
  source_id: randomUUID(),
  occurred_at: NOW,
  not_before: NOW,
  ...over,
});
const markRow = (kind: string, id: string): Row => ({
  tenant_id: A.fixture.tenantId,
  board_kind: kind,
  board_id: id,
});
const stateRow = (kind: string, id: string): Row => ({
  ...markRow(kind, id),
  version: 1,
  refreshed_at: NOW,
  week_start: '2027-03-01',
});
const boardRow = (kind: string, id: string): Row => ({
  ...markRow(kind, id),
  period: 'all',
  rank: 9999,
  membership_id: A.e.learners[0]!.membershipId,
  xp: 0,
});
const diagnostic = (programId: string, skillId: string): Row => ({
  tenant_id: A.fixture.tenantId,
  program_id: programId,
  membership_id: A.e.learners[0]!.membershipId,
  skill_id: skillId,
  num: 1,
  den: 1,
  computed_at: NOW,
});

const CASES: Case[] = [
  {
    name: 'XP ledger -> offering',
    table: 'xp_ledger',
    constraint: 'xp_ledger_offering_fk',
    row: (x) => ledgerRow({ offering_id: x.e.offeringId }),
  },
  {
    name: 'XP ledger -> program',
    table: 'xp_ledger',
    constraint: 'xp_ledger_program_fk',
    row: (x) => ledgerRow({ program_id: x.p.programId }),
  },
  {
    name: 'XP events -> offering',
    table: 'xp_events',
    constraint: 'xp_events_offering_fk',
    row: (x) => eventRow({ offering_id: x.e.offeringId }),
  },
  {
    name: 'XP events -> program',
    table: 'xp_events',
    constraint: 'xp_events_program_fk',
    row: (x) => eventRow({ program_id: x.p.programId }),
  },
  ...(['leaderboard_marks', 'leaderboard_state', 'leaderboard_rows'] as const).flatMap(
    (table): Case[] => {
      const row = {
        leaderboard_marks: markRow,
        leaderboard_state: stateRow,
        leaderboard_rows: boardRow,
      }[table];
      return [
        {
          name: `${table} -> batch`,
          table,
          constraint: `${table}_batch_fk`,
          row: (x) => row('batch', x.p.batchId),
        },
        {
          name: `${table} -> program`,
          table,
          constraint: `${table}_program_fk`,
          row: (x) => row('program', x.p.programId),
        },
      ];
    },
  ),
  {
    name: 'program numbers -> batch',
    table: 'program_stats',
    constraint: 'program_stats_batch_fk',
    row: (x) => ({
      tenant_id: A.fixture.tenantId,
      program_id: A.p.programId,
      batch_id: x.p.batchId,
      learners: 0,
      completed: 0,
      certificates: 0,
      xp_total: 0,
      xp_week: 0,
      active_week: 0,
      on_streak: 0,
      computed_at: NOW,
    }),
  },
  {
    name: 'item numbers -> item',
    table: 'program_item_stats',
    constraint: 'program_item_stats_item_fk',
    row: (x) => ({
      tenant_id: A.fixture.tenantId,
      program_id: A.p.programId,
      batch_id: ZERO,
      item_id: x.itemId,
      completed: 0,
    }),
  },
  {
    name: 'skill numbers -> skill',
    table: 'program_skill_stats',
    constraint: 'program_skill_stats_skill_fk',
    row: (x) => ({
      tenant_id: A.fixture.tenantId,
      program_id: A.p.programId,
      batch_id: ZERO,
      skill_id: x.skillId,
      num: 0,
      den: 0,
      with_evidence: 0,
      below_target: 0,
    }),
  },
  {
    name: 'placement profile -> program',
    table: 'diagnostic_scores',
    constraint: 'diagnostic_scores_program_fk',
    row: (x) => diagnostic(x.p.programId, A.skillId),
  },
  {
    name: 'placement profile -> skill',
    table: 'diagnostic_scores',
    constraint: 'diagnostic_scores_skill_fk',
    row: (x) => diagnostic(A.p.programId, x.skillId),
  },
];

/** rows of the fixture that the valid insert of a case would collide with */
const CLEAR: Record<string, string> = {
  leaderboard_state: 'DELETE FROM lms.leaderboard_state',
  leaderboard_rows: 'DELETE FROM lms.leaderboard_rows',
  program_stats: 'DELETE FROM lms.program_stats',
  program_item_stats: 'DELETE FROM lms.program_item_stats',
  program_skill_stats: 'DELETE FROM lms.program_skill_stats',
  diagnostic_scores: 'DELETE FROM lms.diagnostic_scores',
};

describe('the database refuses a reference into another college', () => {
  it('is asked with row-level security bypassed, so the keys alone answer', async () => {
    const r = await owner.query(
      'SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user',
    );
    expect(r.rows[0].bypass).toBe(true);
  });

  it.each(CASES)('$name', async (c) => {
    // program_item_stats / program_skill_stats hang under a program_stats row: it must exist after the clearing
    const before =
      c.table === 'program_item_stats' || c.table === 'program_skill_stats'
        ? [`DELETE FROM lms.${c.table}`]
        : CLEAR[c.table]
          ? [CLEAR[c.table] as string]
          : [];
    expect(await refusedBy(c.table, c.row(A), before), 'own college').toBeNull();
    expect(await refusedBy(c.table, c.row(B), before), 'other college').toBe(c.constraint);
  });

  it('covers every Part C table that refers to something', async () => {
    const r = await owner.query(
      `SELECT conname FROM pg_constraint WHERE contype = 'f' AND connamespace = 'lms'::regnamespace AND conname = ANY ($1)
        AND convalidated`,
      [CASES.map((c) => c.constraint)],
    );
    expect(r.rowCount).toBe(new Set(CASES.map((c) => c.constraint)).size);
  });
});

// ------------------------------------------------------------------------------------------------ removed members

const boardNames = async (c: TestClient, query = '') =>
  ok(await c.get(`/leaderboards/batch/${A.p.batchId}${query}`));

describe('a member who is removed (not erased)', () => {
  it('leaves the boards, the program numbers and the recommendations at once, and the numbers after the next run', async () => {
    const [top, viewer] = [A.e.learners[0]!, A.e.learners[1]!];
    ok(await top.client.put('/me/leaderboard-preference', { showName: true }));
    const before = await boardNames(viewer.client); // this also fills the cache
    expect(before.items).toHaveLength(N);
    expect(before.items[0].displayName).toBe('Learner1');
    const numbers = ok(await A.admin.get(`/training-batches/${A.p.batchId}/analytics`));
    expect(numbers).toMatchObject({ learners: N, updating: false });
    expect(numbers.summary).not.toBeNull();
    const topCtx = {
      tenantId: A.fixture.tenantId,
      userId: (
        await owner.query('SELECT user_id FROM lms.tenant_memberships WHERE id = $1', [
          top.membershipId,
        ])
      ).rows[0].user_id as string,
    } as RequestContext;
    const mine = await t.app.modules.recommendations.service.mine(topCtx, A.p.programId);
    expect(mine.gaps.length).toBeGreaterThan(0);

    ok(await A.admin.delete(`/members/${topCtx.userId}`));

    // boards: the cached first page and a later page
    const after = await boardNames(viewer.client);
    expect(after.items.map((i: Json) => i.rank)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(JSON.stringify(after)).not.toContain('Learner1');
    const first = await boardNames(viewer.client, '?limit=1');
    expect(first.items.map((i: Json) => i.rank)).toEqual([2]);
    expect(first.nextCursor).toBe(2);
    // a later page is read from the database, which filters too
    const later = await boardNames(viewer.client, '?limit=2&after=1');
    expect(later.items.map((i: Json) => i.rank)).toEqual([2, 3]);

    // program numbers: the head count is current, nothing that still counts the removed member leaves
    for (const url of [
      `/training-batches/${A.p.batchId}/analytics`,
      `/training-programs/${A.p.programId}/analytics`,
    ]) {
      const r = ok(await A.admin.get(url));
      expect(r).toMatchObject({
        learners: N - 1,
        updating: true,
        summary: null,
        suppressed: false,
      });
      expect(r.items).toEqual([]);
      expect(r.skills).toEqual([]);
    }
    // recommendations: not even from the cache that was just filled
    await expect(
      t.app.modules.recommendations.service.mine(topCtx, A.p.programId),
    ).rejects.toMatchObject({ statusCode: 404 });

    // the next run closes the ranks and builds the numbers again, although they are not old
    await runJob(t, 'leaderboards.refresh');
    await runJob(t, 'cohorts.refresh');
    expect((await boardNames(viewer.client)).items.map((i: Json) => i.rank)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    const rebuilt = ok(await A.admin.get(`/training-batches/${A.p.batchId}/analytics`));
    expect(rebuilt).toMatchObject({ learners: N - 1, updating: false });
    expect(rebuilt.items.find((i: Json) => i.itemId === A.itemId).completed).toBe(N - 1);
  }, 120_000);

  it('below five active learners only the head count remains, also before the next run', async () => {
    for (const i of [1, 2]) {
      const id = (
        await owner.query('SELECT user_id FROM lms.tenant_memberships WHERE id = $1', [
          A.e.learners[i]!.membershipId,
        ])
      ).rows[0].user_id;
      ok(await A.admin.delete(`/members/${id}`));
    }
    const r = ok(await A.admin.get(`/training-batches/${A.p.batchId}/analytics`));
    expect(r).toMatchObject({ learners: 4, suppressed: true, summary: null });
  });
});

// ------------------------------------------------------------------------------------------------ who holds the rules

describe('reward.manage', () => {
  it('is held by the institution administrator role and by no other', () => {
    const holders = Object.entries({ ...ACCOUNT_ROLE_PERMISSIONS, ...PARTICIPATION_PERMISSIONS })
      .filter(([, set]) => [...set].includes('reward.manage'))
      .map(([role]) => role);
    expect(holders).toEqual(['institution_admin']);
  });

  it('a trainer does not hold it and has no way to give it to themselves', async () => {
    const me = ok(await trainer.client.get('/auth/me'));
    expect(me.permissions).not.toContain('reward.manage');
    expect(ok(await A.admin.get('/auth/me')).permissions).toContain('reward.manage');
    for (const res of [
      await trainer.client.get('/badges'),
      await trainer.client.post('/badges', {
        key: 'mine',
        name: 'Mine',
        metric: 'total_xp',
        threshold: 1,
      }),
      await trainer.client.get('/rewards/settings'),
      await trainer.client.patch('/rewards/settings', { dailyCap: 100000 }),
      await trainer.client.patch('/recommendations/settings', { maxItems: 1 }),
    ])
      expect(res.statusCode).toBe(403);
    // the only thing that carries permissions is the account role, which a trainer cannot change
    const userId = me.user.id as string;
    const promote = await trainer.client.patch(`/members/${userId}/role`, {
      role: 'institution_admin',
    });
    expect(promote.statusCode).toBe(403);
    expect(ok(await trainer.client.get('/auth/me')).permissions).not.toContain('reward.manage');
  });
});

describe('a trainer and the leaderboard', () => {
  it('sees who is in the batch in the class list, while the board names only those who asked', async () => {
    const list = ok(
      await trainer.client.get(
        `/offerings/${A.e.offeringId}/participants?participation=learner&limit=50`,
      ),
    );
    const names = (list.items as Json[]).map((p) => p.displayName as string);
    for (let i = 4; i <= N; i++) expect(names).toContain(`Learner${i}`);
    const board = await boardNames(trainer.client);
    expect(board.items.length).toBeGreaterThan(0);
    expect(board.items.map((i: Json) => i.displayName)).toEqual(board.items.map(() => null));
  });
});
