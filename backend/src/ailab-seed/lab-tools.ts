import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { loadDotEnv } from '../config/env';
import type { RequestContext } from '../core/context';
import { connectionConfig } from '../db/connection';
import { openRuntime } from '../demo/runtime';
import { assertInstallTarget } from '../program-package/guard';

// What `pnpm ailab:validate-seeds` and `pnpm ailab:warm` share: the guard (not production, this machine's database), the check that a REAL model is
// configured (the mock is refused: a pass rate against canned answers would mean nothing), an in-process copy of the API with the real services and job
// handlers, and ONE college administrator as the caller of the staff "try" path. Nothing is signed in, so two-step sign-in is untouched.

export class LabToolError extends Error {}

export interface LabTools {
  tenantId: string;
  ctx: RequestContext;
  q: (sql: string, p?: unknown[]) => Promise<pg.QueryResult>;
  runPrompt: (
    challengeId: string,
    promptText: string,
  ) => Promise<{
    passed: number;
    total: number;
    score: number | null;
    status: string;
    errorCode: string | null;
  }>;
  ask: (corpusId: string, question: string) => Promise<{ cached: boolean }>;
  callsSoFar: () => Promise<{ total: number; byStatus: Record<string, number> }>;
  close: () => Promise<void>;
}

/** null (with the reason) when the model is the mock or not configured: the caller prints "skipped". */
export function skipReason(env: Record<string, string | undefined>): string | null {
  if (env.AILAB_LLM_PROVIDER !== 'gemini')
    return 'the AI provider is the mock (AILAB_LLM_PROVIDER is not gemini): a pass rate against canned answers would mean nothing';
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL)
    return 'GEMINI_API_KEY and GEMINI_MODEL are not both set in backend/.env';
  return null;
}

/** The database is in the root .env, the model settings in backend/.env; loadEnvFile never overrides a value already set. */
export function loadLabEnv(): void {
  loadDotEnv();
  const backendEnv = join(process.cwd(), '.env');
  if (existsSync(backendEnv)) process.loadEnvFile(backendEnv);
}

export async function openLabTools(slug: string): Promise<LabTools> {
  loadLabEnv();
  const env = process.env;
  assertInstallTarget({ slug, databaseUrls: [env.DATABASE_URL, env.DATABASE_APP_URL] }, env);
  const owner = new pg.Client(
    connectionConfig(
      env.DATABASE_URL as string,
      (env.DB_SSL ?? 'off') as 'off' | 'no-verify' | 'verify-full',
      env.DB_SSL_CA,
    ),
  );
  await owner.connect();
  const q = (sql: string, p: unknown[] = []) => owner.query(sql, p);
  try {
    const t = (await q('SELECT id FROM lms.tenants WHERE slug = $1', [slug])).rows[0]?.id as
      | string
      | undefined;
    if (!t) throw new LabToolError(`no college has the slug "${slug}"`);
    const on = (
      await q("SELECT value FROM lms.tenant_settings WHERE tenant_id = $1 AND key = 'ailab'", [t])
    ).rows[0]?.value;
    if (on?.enabled !== true)
      throw new LabToolError(
        `the AI Skills Lab is not on for "${slug}": run pnpm ailab:seed --slug ${slug} first`,
      );
    const a = (
      await q(
        `SELECT tm.user_id AS id, u.email, u.display_name FROM lms.tenant_memberships tm JOIN lms.member_identity u ON u.tenant_id = tm.tenant_id AND u.membership_id = tm.id
          WHERE tm.tenant_id = $1 AND tm.role = 'institution_admin' AND tm.status = 'active' ORDER BY tm.id LIMIT 1`,
        [t],
      )
    ).rows[0];
    if (!a) throw new LabToolError(`"${slug}" has no active administrator`);
    const rt = await openRuntime({ slug, env });
    const ctx: RequestContext = {
      userId: a.id,
      tenantId: t,
      role: 'institution_admin',
      isPlatformAdmin: false,
      sessionId: 'ailab-tools',
      email: a.email,
      displayName: a.display_name,
      ip: null,
      userAgent: 'ailab-tools',
    };
    const prompt = rt.app.modules.ailab.promptService;
    const rag = rt.app.modules.ailab.ragService;
    let n = 0;
    const runOnce = async (challengeId: string, promptText: string) => {
      n += 1;
      const requestKey = `tools${Date.now().toString(36)}${n}`;
      let started: { run: { id: string } } | undefined;
      for (let attempt = 0; attempt < 8 && !started; attempt++) {
        try {
          started = await prompt.tryReference(ctx, challengeId, { promptText, requestKey });
        } catch (e) {
          const code = (e as { code?: string }).code;
          // a burst limit or an active run: wait and try again with the SAME key
          if (code === 'rate_limited' || code === 'run_in_progress' || code === 'run_cooldown')
            await new Promise((r) => setTimeout(r, 9000));
          else throw e;
        }
      }
      if (!started) throw new LabToolError('the run could not be started (limits)');
      await rt.drain(t, ['ailab.prompt_run']);
      for (let i = 0; i < 120; i++) {
        const d = await prompt.runDetail(ctx, started.run.id);
        if (d.body.status === 'done' || d.body.status === 'failed')
          return {
            passed: d.body.passed,
            total: d.body.total,
            score: d.body.score,
            status: d.body.status,
            errorCode: d.body.errorCode,
          };
        await new Promise((r) => setTimeout(r, 1000));
      }
      throw new LabToolError('a run did not finish in two minutes');
    };

    return {
      tenantId: t,
      ctx,
      q,
      async runPrompt(challengeId, promptText) {
        // The provider answers a burst of calls with 429 now and then: the cases that did succeed are in the cache, so a repeat after a pause
        // costs only the cases that failed.
        let last = await runOnce(challengeId, promptText);
        for (
          let again = 0;
          again < 4 && last.status === 'failed' && last.errorCode === 'ai_unavailable';
          again++
        ) {
          await new Promise((r) => setTimeout(r, 20_000));
          last = await runOnce(challengeId, promptText);
        }
        return last;
      },
      async ask(corpusId, question) {
        const r = await rag.ask(ctx, corpusId, { question, chunkSize: 600, overlap: 50, topK: 3 });
        return { cached: r.cached };
      },
      async callsSoFar() {
        const rows = (
          await q(
            'SELECT status, count(*)::int n FROM lms.ailab_llm_calls WHERE tenant_id = $1 GROUP BY status',
            [t],
          )
        ).rows;
        const byStatus = Object.fromEntries(rows.map((r) => [r.status as string, r.n as number]));
        return { total: rows.reduce((s, r) => s + (r.n as number), 0), byStatus };
      },
      async close() {
        await rt.close();
        await owner.end();
      },
    };
  } catch (e) {
    await owner.end().catch(() => {});
    throw e;
  }
}
