import { createHash } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../config/env';
import { newId } from '../core/uuid';
import { connectionConfig } from '../db/connection';
import { createAuditRecorder, createAuditRepository } from '../modules/audit';
import { type ProgramDefinition, validateDefinition } from './definition';
import { assertInstallTarget, type InstallTarget } from './guard';

// Installs a program definition into ONE college, over the owner connection (docs/irc-backend.md). One transaction: everything or nothing.
// Idempotent per college and version: the same code and version again changes nothing and writes no audit row; another version of a program that is
// already there is REFUSED (upgrading an installed program is not built: docs/post-launch.md). Nothing of another college is read or written: every
// statement names the tenant, and test/program-install.test.ts compares every tenant table of a second college before and after.

export class InstallError extends Error {}

export interface InstallSummary {
  result: 'installed' | 'already_installed' | 'dry_run';
  programId: string | null;
  skills: { created: number; reused: number };
  courses: number;
  offerings: number;
  modules: number;
  items: number;
  stages: number;
}

const recordAudit = createAuditRecorder(createAuditRepository());

const NIL = '00000000-0000-0000-0000-000000000000';
const DOC = '{"type":"doc","content":[]}';

/** A request key that is the same for the same college, code and version (a program has a unique request key per college). */
const requestKey = (tenantId: string, code: string, version: number): string => {
  const h = createHash('md5')
    .update(`program.install:${tenantId}:${code}:${version}`)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

const pos = (i: number) => `${String(i + 1).padStart(3, '0')}x`;

export async function installProgram(
  client: pg.ClientBase,
  rawDefinition: unknown,
  opts: {
    slug: string;
    termId?: string | undefined;
    dryRun?: boolean | undefined;
    log?: (m: string) => void;
  },
): Promise<InstallSummary> {
  const def: ProgramDefinition = validateDefinition(rawDefinition);
  const log = opts.log ?? (() => undefined);
  const summary: InstallSummary = {
    result: 'installed',
    programId: null,
    skills: { created: 0, reused: 0 },
    courses: 0,
    offerings: 0,
    modules: 0,
    items: 0,
    stages: 0,
  };
  await client.query('BEGIN');
  try {
    const tn = await client.query('SELECT id, status FROM lms.tenants WHERE slug = $1', [
      opts.slug,
    ]);
    const tenant = tn.rows[0] as { id: string; status: string } | undefined;
    if (!tenant) throw new InstallError(`there is no college with the slug "${opts.slug}"`);
    if (tenant.status !== 'active')
      throw new InstallError(`the college "${opts.slug}" is not active`);
    const t = tenant.id;
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `program.install:${t}:${def.code}`,
    ]);

    const existing = (
      await client.query(
        'SELECT id, package_code, package_version, deleted_at FROM lms.training_programs WHERE tenant_id = $1 AND code = $2',
        [t, def.code],
      )
    ).rows[0] as
      | {
          id: string;
          package_code: string | null;
          package_version: number | null;
          deleted_at: Date | null;
        }
      | undefined;
    if (existing?.deleted_at)
      throw new InstallError(
        `the program ${def.code} was deleted in this college and its code stays taken`,
      );
    if (existing) {
      if (existing.package_code === def.code && existing.package_version === def.version) {
        await client.query('ROLLBACK');
        return { ...summary, result: 'already_installed', programId: existing.id };
      }
      throw new InstallError(
        existing.package_version === null
          ? `a program with the code ${def.code} already exists in this college and was not installed from a definition`
          : `version ${existing.package_version} of ${def.code} is installed; installing version ${def.version} over it (an upgrade) is not built`,
      );
    }
    const taken = (
      await client.query('SELECT code FROM lms.courses WHERE tenant_id = $1 AND code = ANY($2)', [
        t,
        def.courses.map((c) => c.code),
      ])
    ).rows.map((r) => r.code as string);
    if (taken.length > 0)
      throw new InstallError(
        `these course codes already exist in the college: ${taken.join(', ')}`,
      );

    // the term the offerings run in: the one asked for, else the latest term of the current academic year
    const term = (
      await client.query(
        opts.termId
          ? 'SELECT id FROM lms.terms WHERE tenant_id = $1 AND id = $2'
          : `SELECT x.id FROM lms.terms x JOIN lms.academic_years y ON y.tenant_id = x.tenant_id AND y.id = x.academic_year_id
              WHERE x.tenant_id = $1 AND y.archived_at IS NULL ORDER BY y.is_current DESC, x.start_date DESC LIMIT 1`,
        opts.termId ? [t, opts.termId] : [t],
      )
    ).rows[0] as { id: string } | undefined;
    if (!term)
      throw new InstallError(
        opts.termId
          ? 'that term does not exist in this college'
          : 'the college has no term to run the offerings in: create an academic year and a term first, or pass --term <id>',
      );

    // skills: a skill the college already has (same key) is REUSED, never changed
    const skillIds = new Map<string, string>();
    for (const s of def.skills) {
      const id = newId();
      const ins = await client.query(
        `INSERT INTO lms.skills (id, tenant_id, key, name, description, origin) VALUES ($1, $2, $3, $4, $5, 'package')
         ON CONFLICT (tenant_id, key) DO NOTHING RETURNING id`,
        [id, t, s.key, s.name, s.description ?? ''],
      );
      if (ins.rowCount === 1) {
        skillIds.set(s.key, id);
        summary.skills.created++;
      } else {
        const ex = await client.query(
          'SELECT id FROM lms.skills WHERE tenant_id = $1 AND key = $2',
          [t, s.key],
        );
        skillIds.set(s.key, ex.rows[0].id as string);
        summary.skills.reused++;
      }
    }

    // courses, one offering each (draft: the college publishes), modules, items
    const offeringIds = new Map<string, string>();
    const itemIds = new Map<string, string>();
    for (const c of def.courses) {
      const courseId = newId();
      await client.query(
        `INSERT INTO lms.courses (id, tenant_id, code, title, description, origin) VALUES ($1, $2, $3, $4, $5, 'tenant')`,
        [courseId, t, c.code, c.title, c.description ?? ''],
      );
      summary.courses++;
      const offeringId = newId();
      await client.query(
        `INSERT INTO lms.course_offerings (id, tenant_id, course_id, term_id, label, status) VALUES ($1, $2, $3, $4, '', 'draft')`,
        [offeringId, t, courseId, term.id],
      );
      offeringIds.set(c.code, offeringId);
      summary.offerings++;
      for (const [mi, m] of c.modules.entries()) {
        const moduleId = newId();
        await client.query(
          `INSERT INTO lms.content_modules (id, tenant_id, offering_id, title, position, published) VALUES ($1, $2, $3, $4, $5, true)`,
          [moduleId, t, offeringId, m.title, pos(mi)],
        );
        summary.modules++;
        for (const [ii, it] of m.items.entries()) {
          const itemId = newId();
          itemIds.set(it.key, itemId);
          await client.query(
            `INSERT INTO lms.content_items (id, tenant_id, offering_id, module_id, kind, title, position, published, required, body)
             VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9::jsonb)`,
            [
              itemId,
              t,
              offeringId,
              moduleId,
              it.kind,
              it.title,
              pos(ii),
              it.required ?? true,
              it.kind === 'text' ? DOC : null,
            ],
          );
          summary.items++;
          if (it.kind === 'assessment' && it.passingScore !== undefined)
            await client.query(
              'UPDATE lms.assessments SET passing_score = $3 WHERE tenant_id = $1 AND item_id = $2',
              [t, itemId, it.passingScore],
            );
          for (const tag of it.skillTags ?? [])
            await client.query(
              `INSERT INTO lms.skill_tags (tenant_id, skill_id, target_kind, target_id, weight) VALUES ($1, $2, 'assessment_item', $3, $4)`,
              [t, skillIds.get(tag.skill), itemId, tag.weight],
            );
        }
      }
    }

    // the program
    const id = (key: string | undefined) => (key === undefined ? undefined : itemIds.get(key));
    const rules: Record<string, unknown> = {};
    const cr = def.completionRules;
    if (cr.minLearningPercent !== undefined) rules.minLearningPercent = cr.minLearningPercent;
    if (cr.mandatory?.length) rules.mandatoryItemIds = cr.mandatory.map((k) => id(k));
    if (cr.practical?.length) rules.practicalItemIds = cr.practical.map((k) => id(k));
    if (cr.finalPassed !== undefined) rules.finalPassed = cr.finalPassed;
    if (cr.minFinalPercent !== undefined) rules.minFinalPercent = cr.minFinalPercent;
    const programId = newId();
    await client.query(
      `INSERT INTO lms.training_programs (id, tenant_id, code, title, description, duration_weeks, status, completion_rules, level_thresholds,
                                          final_item_id, require_platform_approval, show_scores_in_verification, origin, package_code,
                                          package_version, request_key, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7::jsonb, $8::jsonb, $9, $10, $11, 'package', $3, $12, $13::uuid, $14)`,
      [
        programId,
        t,
        def.code,
        def.title,
        def.description ?? '',
        def.durationWeeks ?? 12,
        JSON.stringify(rules),
        JSON.stringify(def.levelThresholds),
        id(def.final) ?? null,
        def.requirePlatformApproval ?? false,
        def.showScoresInVerification ?? false,
        def.version,
        requestKey(t, def.code, def.version),
        NIL,
      ],
    );
    summary.programId = programId;
    for (const s of def.skills)
      await client.query(
        `INSERT INTO lms.program_skills (tenant_id, program_id, skill_id, levels, min_percent)
         VALUES ($1, $2, $3, COALESCE($4::jsonb, '[{"name":"Beginner","minPercent":0},{"name":"Intermediate","minPercent":50},{"name":"Proficient","minPercent":75}]'::jsonb), $5)`,
        [
          t,
          programId,
          skillIds.get(s.key),
          s.levels ? JSON.stringify(s.levels) : null,
          s.minPercent ?? null,
        ],
      );
    for (const [si, s] of def.stages.entries()) {
      const stageId = newId();
      await client.query(
        `INSERT INTO lms.training_stages (id, tenant_id, program_id, position, title, milestone_item_id) VALUES ($1, $2, $3, $4, $5, $6)`,
        [stageId, t, programId, si + 1, s.title, id(s.milestone) ?? null],
      );
      for (const c of s.courses)
        await client.query(
          `INSERT INTO lms.stage_offerings (tenant_id, program_id, stage_id, offering_id) VALUES ($1, $2, $3, $4)`,
          [t, programId, stageId, offeringIds.get(c)],
        );
      summary.stages++;
    }

    // audited in the same transaction; no actor (the owner's command), the source says so
    await recordAudit(drizzle({ client: client as pg.Client }), t, {
      actorUserId: null,
      action: 'program.package_installed',
      targetType: 'training_program',
      targetId: programId,
      metadata: {
        source: 'owner-cli',
        code: def.code,
        version: def.version,
        courses: summary.courses,
        items: summary.items,
        skills: summary.skills,
      },
    });
    if (opts.dryRun) {
      await client.query('ROLLBACK');
      log('dry run: nothing was written');
      return { ...summary, result: 'dry_run', programId: null };
    }
    await client.query('COMMIT');
    return summary;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

export interface InstallCommand extends Omit<InstallTarget, 'databaseUrls'> {
  definition: unknown;
  termId?: string | undefined;
  dryRun?: boolean | undefined;
  log?: (m: string) => void;
}

/** The guarded entry: checks the target, opens the owner connection, installs. */
export async function runInstall(cmd: InstallCommand): Promise<InstallSummary> {
  loadDotEnv();
  const ownerEnv = parseOwnerEnv();
  assertInstallTarget({
    slug: cmd.slug,
    databaseUrls: [ownerEnv.DATABASE_URL],
    allowProduction: cmd.allowProduction,
    confirmProduction: cmd.confirmProduction,
  });
  const client = new pg.Client(
    connectionConfig(ownerEnv.DATABASE_URL, ownerEnv.DB_SSL, ownerEnv.DB_SSL_CA),
  );
  await client.connect();
  try {
    return await installProgram(client, cmd.definition, {
      slug: cmd.slug,
      termId: cmd.termId,
      dryRun: cmd.dryRun,
      log: cmd.log,
    });
  } finally {
    await client.end();
  }
}
