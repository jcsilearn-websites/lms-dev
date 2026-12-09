import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { loadDotEnv, parseOwnerEnv } from '../config/env';
import { newId } from '../core/uuid';
import { connectionConfig } from '../db/connection';
import { definitions, SECURITY_DEFINITIONS } from '../modules/ailab';
import { createAuditRecorder, createAuditRepository } from '../modules/audit';
import { assertInstallTarget, type InstallTarget } from '../program-package/guard';
import { HANDBOOK_DESCRIPTION, HANDBOOK_DOCUMENTS, HANDBOOK_GOLD, HANDBOOK_TITLE } from './content';
import { PROMPT_CHALLENGES } from './prompt-content';

// `pnpm ailab:seed --slug <college> [--dry-run]`: switches the AI Skills Lab on for ONE college and installs the sample College Handbook.
// Owner connection, one transaction, idempotent (the corpus is found by its title), the same target guard as demo:seed and
// program:install (src/program-package/guard.ts). Later parts of step 16 add their sample content to this command.

export class AilabSeedError extends Error {}

export interface AilabSeedSummary {
  result: 'installed' | 'already_installed' | 'dry_run';
  enabled: boolean;
  corpora: number;
  documents: number;
  gold: number;
  challenges: number;
  challengeCases: number;
  /** Power BI & Data Analytics challenges of the registry (step 16 part 3), published */
  dataChallenges: number;
  /** Security Lab challenges of the registry (step 16 part 4), published */
  securityChallenges: number;
}

const recordAudit = createAuditRecorder(createAuditRepository());

export async function installAilabSample(
  client: pg.ClientBase,
  opts: { slug: string; dryRun?: boolean | undefined; log?: (m: string) => void },
): Promise<AilabSeedSummary> {
  const log = opts.log ?? (() => undefined);
  await client.query('BEGIN');
  try {
    const tenant = await client.query<{ id: string }>(
      'SELECT id FROM lms.tenants WHERE slug = $1',
      [opts.slug],
    );
    const t = tenant.rows[0]?.id;
    if (!t) throw new AilabSeedError(`no college has the slug "${opts.slug}"`);
    // switch the lab on, keeping the college's own caps
    await client.query(
      `INSERT INTO lms.tenant_settings (id, tenant_id, key, value)
       VALUES (lms.uuid_v7(), $1, 'ailab', '{"enabled":true,"dailyCallsPerMember":300}'::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET
         value = '{"dailyCallsPerMember":300}'::jsonb || lms.tenant_settings.value || '{"enabled":true}'::jsonb, updated_at = now()`,
      [t],
    );
    const summary: AilabSeedSummary = {
      result: 'installed',
      enabled: true,
      corpora: 0,
      documents: 0,
      gold: 0,
      challenges: 0,
      challengeCases: 0,
      dataChallenges: 0,
      securityChallenges: 0,
    };
    const have = await client.query(
      'SELECT 1 FROM lms.ailab_corpora WHERE tenant_id = $1 AND title = $2',
      [t, HANDBOOK_TITLE],
    );
    if (have.rows.length > 0) {
      summary.result = 'already_installed';
    } else {
      const corpusId = newId();
      await client.query(
        `INSERT INTO lms.ailab_corpora (tenant_id, id, title, description, created_at, updated_at) VALUES ($1, $2, $3, $4, now(), now())`,
        [t, corpusId, HANDBOOK_TITLE, HANDBOOK_DESCRIPTION],
      );
      summary.corpora = 1;
      let i = 0;
      for (const d of HANDBOOK_DOCUMENTS) {
        await client.query(
          `INSERT INTO lms.ailab_documents (tenant_id, id, corpus_id, title, body, position, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
          [t, newId(), corpusId, d.title, d.body, ++i],
        );
        summary.documents++;
      }
      i = 0;
      for (const g of HANDBOOK_GOLD) {
        await client.query(
          `INSERT INTO lms.ailab_gold_questions (tenant_id, id, corpus_id, question, expected_snippet, visible, position, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
          [t, newId(), corpusId, g.question, g.expectedSnippet, g.visible, ++i],
        );
        summary.gold++;
      }
      await recordAudit(drizzle({ client: client as pg.Client }), t, {
        actorUserId: null,
        action: 'ailab.sample_installed',
        targetType: 'ailab_corpus',
        targetId: corpusId,
        metadata: { source: 'owner-cli', documents: summary.documents, gold: summary.gold },
      });
    }
    // the Prompt Arena (part 2): created by the college's first administrator (else its first active member); found again by title
    const author = await client.query<{ id: string }>(
      `SELECT id FROM lms.tenant_memberships WHERE tenant_id = $1 AND status = 'active'
        ORDER BY (role = 'institution_admin') DESC, created_at, id LIMIT 1`,
      [t],
    );
    const authorId = author.rows[0]?.id;
    if (!authorId)
      throw new AilabSeedError('the college has no active member to author the challenges');
    for (const c of PROMPT_CHALLENGES) {
      const exists = await client.query(
        'SELECT 1 FROM lms.ailab_prompt_challenges WHERE tenant_id = $1 AND title = $2',
        [t, c.title],
      );
      if (exists.rows.length > 0) continue;
      const id = newId();
      await client.query(
        `INSERT INTO lms.ailab_prompt_challenges (tenant_id, id, kind, title, brief, task_spec, hidden_context, target_tokens, max_prompt_chars,
                                                  checker, status, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 2000, jsonb_build_object('mode', $9::text), 'published', $10, now(), now())`,
        [
          t,
          id,
          c.kind,
          c.title,
          c.brief,
          c.taskSpec,
          c.hiddenContext ?? null,
          c.targetTokens,
          c.mode,
          authorId,
        ],
      );
      let order = 0;
      for (const k of c.cases) {
        await client.query(
          `INSERT INTO lms.ailab_prompt_cases (tenant_id, id, challenge_id, input_text, expected, visible, sort_order)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
          [t, newId(), id, k.input, JSON.stringify(k.expected), k.visible, ++order],
        );
        summary.challengeCases++;
      }
      summary.challenges++;
      await recordAudit(drizzle({ client: client as pg.Client }), t, {
        actorUserId: null,
        action: 'ailab.prompt_sample_installed',
        targetType: 'ailab_prompt_challenge',
        targetId: id,
        metadata: { source: 'owner-cli', kind: c.kind, title: c.title, cases: c.cases.length },
      });
    }
    // the data challenges of the code registry (part 3): found again by key, published (the question logic lives in code)
    for (const d of definitions('data')) {
      const exists = await client.query(
        'SELECT 1 FROM lms.ailab_data_challenges WHERE tenant_id = $1 AND key = $2',
        [t, d.key],
      );
      if (exists.rows.length > 0) continue;
      const id = newId();
      await client.query(
        `INSERT INTO lms.ailab_data_challenges (tenant_id, id, key, title, brief, status, attempts_cap, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'published', 5, $6, now(), now())`,
        [t, id, d.key, d.title, d.brief, authorId],
      );
      summary.dataChallenges++;
      await recordAudit(drizzle({ client: client as pg.Client }), t, {
        actorUserId: null,
        action: 'ailab.data_sample_installed',
        targetType: 'ailab_data_challenge',
        targetId: id,
        metadata: { source: 'owner-cli', key: d.key },
      });
    }
    // the Security Lab challenges of the code registry (part 4): found again by key, published
    for (const d of SECURITY_DEFINITIONS) {
      const exists = await client.query(
        'SELECT 1 FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND key = $2',
        [t, d.key],
      );
      if (exists.rows.length > 0) continue;
      const id = newId();
      await client.query(
        `INSERT INTO lms.ailab_security_challenges (tenant_id, id, key, kind, title, brief, status, attempts_cap, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'published', 5, $7, now(), now())`,
        [t, id, d.key, d.kind, d.title, d.brief, authorId],
      );
      summary.securityChallenges++;
      await recordAudit(drizzle({ client: client as pg.Client }), t, {
        actorUserId: null,
        action: 'ailab.security_sample_installed',
        targetType: 'ailab_security_challenge',
        targetId: id,
        metadata: { source: 'owner-cli', key: d.key },
      });
    }
    if (
      summary.result === 'already_installed' &&
      (summary.challenges > 0 || summary.dataChallenges > 0 || summary.securityChallenges > 0)
    )
      summary.result = 'installed';
    if (opts.dryRun) {
      await client.query('ROLLBACK');
      log('dry run: nothing was written');
      return { ...summary, result: 'dry_run' };
    }
    await client.query('COMMIT');
    return summary;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

export interface AilabSeedCommand extends Omit<InstallTarget, 'databaseUrls'> {
  dryRun?: boolean | undefined;
  log?: (m: string) => void;
}

/** The guarded entry: checks the target, opens the owner connection, installs. */
export async function runAilabSeed(cmd: AilabSeedCommand): Promise<AilabSeedSummary> {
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
    return await installAilabSample(client, { slug: cmd.slug, dryRun: cmd.dryRun, log: cmd.log });
  } finally {
    await client.end();
  }
}
