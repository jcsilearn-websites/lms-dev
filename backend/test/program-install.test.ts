import { readFileSync } from 'node:fs';
import path from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DefinitionError } from '../src/program-package/definition';
import { InstallError, installProgram } from '../src/program-package/install';
import { makeApp, type TestApp } from './app';
import type { TestClient } from './client';
import { type Json, loginAs, ok, type Structure, structure } from './courses-helpers';
import { type AuthFixture, createAuthFixture, testOwnerPool } from './support';

// Step 15: `pnpm program:install` (src/program-package, docs/irc-backend.md): the example IRC definition into one college over the owner connection.
// Idempotent per college and version, audited, atomic, and it touches nothing of another college.

let owner: pg.Pool;
let t: TestApp;
let A: AuthFixture;
let B: AuthFixture;
let admin: TestClient;
let st: Structure;

const DEF = (): Record<string, Json> =>
  JSON.parse(readFileSync(path.join(__dirname, '../program-packages/irc.example.json'), 'utf8'));

beforeAll(async () => {
  owner = testOwnerPool(4);
  t = makeApp({ logLevel: 'error', env: { TENANT_CACHE_TTL_MS: '3600000' } });
  A = await createAuthFixture(owner, 'pi-a');
  B = await createAuthFixture(owner, 'pi-b');
  await t.app.ready();
  admin = await loginAs(t, A.host, A.adminEmail);
  st = await structure(admin);
  // college B also has a term, so an install into A could wrongly reach it
  await structure(await loginAs(t, B.host, B.adminEmail));
});
afterAll(async () => {
  await t.close();
  await owner.end();
});

const install = async (
  slug: string,
  def: unknown,
  over: { dryRun?: boolean; termId?: string } = {},
) => {
  const c = await owner.connect();
  try {
    return await installProgram(c as unknown as pg.Client, def, { slug, ...over });
  } finally {
    c.release();
  }
};

/** a fingerprint of EVERY row of one college in EVERY table that has a tenant_id: counts and a hash of the row text */
async function fingerprint(tenantId: string): Promise<Record<string, string>> {
  const tables = (
    await owner.query(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = 'lms' AND column_name = 'tenant_id' ORDER BY table_name`,
    )
  ).rows.map((r) => r.table_name as string);
  const out: Record<string, string> = {};
  for (const tb of tables) {
    const r = await owner.query(
      `SELECT count(*)::int AS n, coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM lms.${tb} x WHERE tenant_id = $1`,
      [tenantId],
    );
    out[tb] = `${r.rows[0].n}:${r.rows[0].h}`;
  }
  return out;
}

describe('installing the example IRC definition', () => {
  it('creates the whole structure, in draft, audited, and nothing of another college changes', async () => {
    const before = await fingerprint(B.tenantId);
    const r = await install(A.slug, DEF());
    expect(r).toMatchObject({
      result: 'installed',
      courses: 4,
      offerings: 4,
      stages: 4,
      skills: { created: 5, reused: 0 },
    });
    expect(r.items).toBe(4 * 3 + 4 + 1); // 12 lessons, 4 milestones, 1 practical task
    // college B: every table, byte for byte
    expect(await fingerprint(B.tenantId)).toEqual(before);

    const p = (
      await owner.query(
        `SELECT * FROM lms.training_programs WHERE tenant_id = $1 AND code = 'IRC'`,
        [A.tenantId],
      )
    ).rows;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({
      status: 'draft',
      origin: 'package',
      package_code: 'IRC',
      package_version: 1,
      title: 'Industry Readiness Certification',
    });
    // the rules refer to REAL item ids of this college's offerings, and the final assessment is one of them
    const ids = (
      await owner.query(
        `SELECT id FROM lms.content_items WHERE tenant_id = $1 AND offering_id IN
           (SELECT offering_id FROM lms.stage_offerings WHERE tenant_id = $1 AND program_id = $2)`,
        [A.tenantId, p[0].id],
      )
    ).rows.map((x) => x.id as string);
    const rules = p[0].completion_rules;
    expect(rules.minLearningPercent).toBe(85);
    expect(rules.mandatoryItemIds).toHaveLength(3);
    expect(rules.practicalItemIds).toHaveLength(1);
    for (const id of [...rules.mandatoryItemIds, ...rules.practicalItemIds, p[0].final_item_id])
      expect(ids).toContain(id);
    // the milestone of every stage is an assessment with the passing score of the definition
    const stages = (
      await owner.query(
        `SELECT s.position, s.milestone_item_id, a.passing_score, ci.kind FROM lms.training_stages s
           JOIN lms.content_items ci ON ci.tenant_id = s.tenant_id AND ci.id = s.milestone_item_id
           JOIN lms.assessments a ON a.tenant_id = ci.tenant_id AND a.item_id = ci.id
          WHERE s.tenant_id = $1 AND s.program_id = $2 ORDER BY s.position`,
        [A.tenantId, p[0].id],
      )
    ).rows;
    expect(stages.map((s) => s.kind)).toEqual([
      'assessment',
      'assessment',
      'assessment',
      'assessment',
    ]);
    expect(stages.map((s) => Number(s.passing_score))).toEqual([60, 60, 60, 65]);
    // offerings are drafts, in the college's term
    const off = (
      await owner.query(
        `SELECT o.status, o.term_id FROM lms.course_offerings o JOIN lms.stage_offerings so ON so.tenant_id = o.tenant_id AND so.offering_id = o.id
          WHERE o.tenant_id = $1 AND so.program_id = $2`,
        [A.tenantId, p[0].id],
      )
    ).rows;
    expect(off).toHaveLength(4);
    for (const o of off) expect(o).toMatchObject({ status: 'draft', term_id: st.termId });
    // skill tags carry the weights, program skills the minimum proficiency
    expect(
      Number(
        (
          await owner.query(`SELECT count(*)::int AS n FROM lms.skill_tags WHERE tenant_id = $1`, [
            A.tenantId,
          ])
        ).rows[0].n,
      ),
    ).toBeGreaterThan(0);
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM lms.program_skills WHERE tenant_id = $1 AND program_id = $2 AND min_percent IS NOT NULL`,
          [A.tenantId, p[0].id],
        )
      ).rows[0].n,
    ).toBe(2);
    // audited, once, with no content of any person
    const audit = (
      await owner.query(
        `SELECT actor_user_id, metadata FROM lms.audit_log WHERE tenant_id = $1 AND action = 'program.package_installed'`,
        [A.tenantId],
      )
    ).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_user_id).toBeNull();
    expect(audit[0].metadata).toMatchObject({ source: 'owner-cli', code: 'IRC', version: 1 });
    // the college's administrator sees it through the API, as any program, and the program is valid for the evaluator
    const detail = ok(await admin.get(`/training-programs/${p[0].id}`));
    expect(detail.stages).toHaveLength(4);
    expect(detail.skills).toHaveLength(5);
    expect(detail.finalItemId).toBe(p[0].final_item_id);
  });

  it('is idempotent: the same version again changes nothing and writes no audit row', async () => {
    const before = await fingerprint(A.tenantId);
    const again = await install(A.slug, DEF());
    expect(again.result).toBe('already_installed');
    expect(again.programId).toBeTruthy();
    expect(await fingerprint(A.tenantId)).toEqual(before);
  });

  it('refuses another version over an installed one, and a program that was made by hand', async () => {
    const v2 = { ...DEF(), version: 2 };
    await expect(install(A.slug, v2)).rejects.toThrow(/not built/);
    // a hand-made program with the code of the definition
    const code = 'HAND';
    ok(
      await admin.post('/training-programs', {
        requestKey: crypto.randomUUID(),
        code,
        title: 'By hand',
      }),
    );
    await expect(install(A.slug, { ...DEF(), code, version: 1 })).rejects.toThrow(
      /not installed from a definition/,
    );
  });

  it('a dry run writes nothing; an unknown college, a missing term and a clash of course codes are refused with nothing written', async () => {
    const before = await fingerprint(B.tenantId);
    const dry = await install(B.slug, DEF(), { dryRun: true });
    expect(dry).toMatchObject({ result: 'dry_run', courses: 4, programId: null });
    expect(await fingerprint(B.tenantId)).toEqual(before);
    await expect(install('no-such-college', DEF())).rejects.toThrow(InstallError);
    await expect(
      install(B.slug, DEF(), { termId: '00000000-0000-7000-8000-000000000000' }),
    ).rejects.toThrow(/term/);
    // college A already has the IRC courses: another program code that reuses them is a clash
    await expect(install(A.slug, { ...DEF(), code: 'IRC2' })).rejects.toThrow(
      /course codes already exist/,
    );
    expect(await fingerprint(B.tenantId)).toEqual(before);
  });

  it('a failure in the middle rolls EVERYTHING back (atomic)', async () => {
    const before = await fingerprint(B.tenantId);
    // a skill tag on a skill key the definition declares twice makes the second insert of the key fail late in the install
    const def = DEF();
    def.skills.push({ ...def.skills[0] }); // duplicate key: caught by validation, before any write
    await expect(install(B.slug, def)).rejects.toThrow(DefinitionError);
    // a database-level failure after writes started: a college whose term is archived away is simulated by a clashing request key
    await owner.query(
      `INSERT INTO lms.training_programs (id, tenant_id, code, title, request_key, created_by)
       VALUES (lms.uuid_v7(), $1::uuid, 'ZZ-HOLD', 'hold', md5('program.install:' || $1::uuid::text || ':IRC:1')::uuid, '00000000-0000-0000-0000-000000000000')`,
      [B.tenantId],
    );
    await expect(install(B.slug, DEF())).rejects.toThrow(/request_key|duplicate/);
    const after = await fingerprint(B.tenantId);
    // only the held row exists: no course, offering, item, skill or audit row of the failed install is left
    for (const table of [
      'courses',
      'course_offerings',
      'content_items',
      'content_modules',
      'skills',
      'training_stages',
      'stage_offerings',
    ])
      expect(after[table], table).toBe(before[table]);
    expect(
      Number(
        (
          await owner.query(
            `SELECT count(*)::int AS n FROM lms.audit_log WHERE tenant_id = $1 AND action = 'program.package_installed'`,
            [B.tenantId],
          )
        ).rows[0].n,
      ),
    ).toBe(0);
  });

  it('two installs at the same moment make ONE program (advisory lock, held-lock race)', async () => {
    const C = await createAuthFixture(owner, 'pi-c');
    await structure(await loginAs(t, C.host, C.adminEmail));
    const holder = await owner.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `program.install:${C.tenantId}:IRC`,
      ]);
      const both = Promise.allSettled([install(C.slug, DEF()), install(C.slug, DEF())]);
      const until = Date.now() + 10_000;
      for (;;) {
        const w = await owner.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND wait_event = 'advisory'`,
        );
        if (Number(w.rows[0].n) >= 2) break;
        if (Date.now() > until) throw new Error('the installs never waited on the lock');
        await new Promise((r) => setTimeout(r, 25));
      }
      await holder.query('COMMIT');
      const results = await both;
      const states = results
        .map((x) => (x.status === 'fulfilled' ? x.value.result : 'error'))
        .sort();
      expect(states).toEqual(['already_installed', 'installed']);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
    expect(
      Number(
        (
          await owner.query(
            `SELECT count(*)::int AS n FROM lms.training_programs WHERE tenant_id = $1 AND code = 'IRC'`,
            [C.tenantId],
          )
        ).rows[0].n,
      ),
    ).toBe(1);
    expect(
      Number(
        (
          await owner.query(`SELECT count(*)::int AS n FROM lms.courses WHERE tenant_id = $1`, [
            C.tenantId,
          ])
        ).rows[0].n,
      ),
    ).toBe(4);
  });

  it('a skill the college already has is reused, never changed', async () => {
    const D = await createAuthFixture(owner, 'pi-d');
    const dAdmin = await loginAs(t, D.host, D.adminEmail);
    await structure(dAdmin);
    ok(
      await dAdmin.post('/skills', {
        key: 'communication',
        name: 'Our own communication',
        description: 'ours',
      }),
    );
    const r = await install(D.slug, DEF());
    expect(r.skills).toEqual({ created: 4, reused: 1 });
    expect(
      (
        await owner.query(
          `SELECT name, origin FROM lms.skills WHERE tenant_id = $1 AND key = 'communication'`,
          [D.tenantId],
        )
      ).rows[0],
    ).toEqual({ name: 'Our own communication', origin: 'tenant' });
  });
});
