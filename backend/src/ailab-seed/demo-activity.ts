import { createHash } from 'node:crypto';
import type pg from 'pg';
import { SECURITY_RULES_VERSION } from '../contracts';
import { PUZZLE_IDS } from '../modules/ailab';

// DEMO DATA ONLY. `pnpm ailab:seed --slug demo-... --demo-activity` writes clearly synthetic attempts, prompt runs and RAG runs for the demo
// college's learners, straight into the tables (no model call, no job), so the progress cards, the leaderboards and the staff summary are not
// empty in a demo. Nothing here is a real person's work: every request key starts with "demo-". The rows go away with the college
// (`pnpm demo:reset` -> deleteTenantCascade), and running this again adds nothing (the keys are unique per member).
// The scores follow a fixed, repeatable spread (a hash of the member and the challenge), NOT a random one: two runs give the same demo.

export const DEMO_LEARNERS = 30;

/** the request key of a demo row: unique per member, so one per challenge */
const demoKey = (challengeId: string): string =>
  `demo-${challengeId.replace(/-/g, '').slice(0, 20)}`;

/** a repeatable number in [0, 1) for (member, label) */
function unit(member: string, label: string): number {
  const h = createHash('sha256').update(`${member}|${label}`).digest();
  return h.readUInt32BE(0) / 0x1_0000_0000;
}

/** a score with a believable spread: most between 45 and 95, a few low, a few perfect */
function spreadScore(member: string, label: string): number {
  const u = unit(member, label);
  if (u < 0.08) return Math.round(15 + unit(member, `${label}:lo`) * 30);
  if (u > 0.93) return 100;
  return Math.round(45 + ((u - 0.08) / 0.85) * 50);
}

export interface DemoActivitySummary {
  members: number;
  ragRuns: number;
  promptRuns: number;
  dataAttempts: number;
  securityAttempts: number;
  flagSolves: number;
}

export async function seedDemoActivity(
  client: pg.ClientBase,
  opts: { slug: string; log?: (m: string) => void },
): Promise<DemoActivitySummary> {
  const log = opts.log ?? (() => undefined);
  await client.query('BEGIN');
  try {
    const t = (
      await client.query<{ id: string }>('SELECT id FROM lms.tenants WHERE slug = $1', [opts.slug])
    ).rows[0]?.id;
    if (!t) throw new Error(`no college has the slug "${opts.slug}"`);
    const members = (
      await client.query<{ id: string }>(
        `SELECT tm.id FROM lms.tenant_memberships tm
          WHERE tm.tenant_id = $1 AND tm.status = 'active' AND tm.role = 'member'
          ORDER BY tm.id LIMIT $2`,
        [t, DEMO_LEARNERS],
      )
    ).rows.map((r) => r.id);
    if (members.length === 0)
      throw new Error('the college has no active members: run pnpm demo:seed first');
    const out: DemoActivitySummary = {
      members: members.length,
      ragRuns: 0,
      promptRuns: 0,
      dataAttempts: 0,
      securityAttempts: 0,
      flagSolves: 0,
    };

    const corpus = (
      await client.query<{ id: string; version: number }>(
        `SELECT id, version FROM lms.ailab_corpora WHERE tenant_id = $1 AND status = 'active' ORDER BY created_at LIMIT 1`,
        [t],
      )
    ).rows[0];
    const gold = corpus
      ? ((
          await client.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM lms.ailab_gold_questions WHERE tenant_id = $1 AND corpus_id = $2',
            [t, corpus.id],
          )
        ).rows[0]?.n ?? 0)
      : 0;
    const prompts = (
      await client.query<{ id: string; total: number }>(
        `SELECT c.id, (SELECT count(*)::int FROM lms.ailab_prompt_cases pc WHERE pc.tenant_id = c.tenant_id AND pc.challenge_id = c.id) AS total
         FROM lms.ailab_prompt_challenges c WHERE c.tenant_id = $1 AND c.status = 'published' ORDER BY c.created_at`,
        [t],
      )
    ).rows;
    const data = (
      await client.query<{ id: string }>(
        `SELECT id FROM lms.ailab_data_challenges WHERE tenant_id = $1 AND status = 'published' ORDER BY created_at`,
        [t],
      )
    ).rows;
    const security = (
      await client.query<{ id: string; kind: string }>(
        `SELECT id, kind FROM lms.ailab_security_challenges WHERE tenant_id = $1 AND status = 'published' ORDER BY created_at`,
        [t],
      )
    ).rows;

    for (const [i, m] of members.entries()) {
      // not everyone does everything: a member joins a domain with a fixed chance, so the summary shows Aware / Practitioner / Proven and not-started
      const joins = (label: string, p: number) => unit(m, `join:${label}`) < p;
      const day = (n: number): Date => new Date(Date.now() - (1 + ((i * 7 + n) % 20)) * 86_400_000);

      if (corpus && gold > 0 && joins('llm', 0.8)) {
        for (const attempt of [0, 1, 2]) {
          const hits = Math.min(
            gold,
            Math.round(gold * (spreadScore(m, `rag${attempt}`) / 100) * (0.7 + attempt * 0.15)),
          );
          const marker = JSON.stringify([{ demo: true, attempt }]);
          const r = await client.query(
            `INSERT INTO lms.ailab_rag_runs (tenant_id, id, corpus_id, corpus_version, membership_id, chunk_size, overlap, top_k, hits, total, details, created_at)
             SELECT $1, lms.uuid_v7(), $2, $3, $4, 600, 50, 3, $5, $6, $7::jsonb, $8
              WHERE NOT EXISTS (SELECT 1 FROM lms.ailab_rag_runs x WHERE x.tenant_id = $1 AND x.membership_id = $4 AND x.details = $7::jsonb)`,
            [t, corpus.id, corpus.version, m, hits, gold, marker, day(attempt)],
          );
          out.ragRuns += r.rowCount ?? 0;
        }
      }

      if (joins('genai', 0.75)) {
        for (const c of prompts) {
          if (!joins(`genai:${c.id}`, 0.8) || c.total < 1) continue;
          const key = demoKey(c.id);
          const passed = Math.min(
            c.total,
            Math.round((c.total * spreadScore(m, `run:${c.id}`)) / 100),
          );
          const score = Math.round((100 * passed) / c.total);
          const r = await client.query(
            `INSERT INTO lms.ailab_prompt_runs (tenant_id, id, challenge_id, membership_id, request_key, prompt_text, reference, status, passed, total,
                prompt_tokens_estimate, score, budget_day, created_at, started_at, finished_at, touched_at)
             SELECT $1, lms.uuid_v7(), $2, $3, $4, 'Demo data: a synthetic prompt, no model was called.', false, 'done', $5, $6, 40, $7,
                    $9::date, $8, $8, $8, $8
              WHERE NOT EXISTS (SELECT 1 FROM lms.ailab_prompt_runs x WHERE x.tenant_id = $1 AND x.membership_id = $3 AND x.request_key = $4)`,
            [t, c.id, m, key, passed, c.total, score, day(1), day(1)],
          );
          out.promptRuns += r.rowCount ?? 0;
        }
      }

      if (joins('data', 0.7)) {
        for (const c of data) {
          if (!joins(`data:${c.id}`, 0.85)) continue;
          const total = 10;
          const score = Math.round(spreadScore(m, `data:${c.id}`) / 10) * 10;
          const correct = score / 10;
          const r = await client.query(
            `INSERT INTO lms.ailab_data_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score,
                definition_version, seed_version, created_at)
             SELECT $1, lms.uuid_v7(), $2, $3, $7, '{}'::jsonb, '[]'::jsonb, $4, $5, $6, 1, 1, $8
              WHERE NOT EXISTS (SELECT 1 FROM lms.ailab_data_attempts x WHERE x.tenant_id = $1 AND x.membership_id = $3 AND x.request_key = $7)`,
            [t, c.id, m, correct, total, score, demoKey(c.id), day(2)],
          );
          out.dataAttempts += r.rowCount ?? 0;
          if (r.rowCount) {
            await client.query(
              `INSERT INTO lms.ailab_data_attempt_counters (tenant_id, challenge_id, membership_id, used) VALUES ($1, $2, $3, 1)
               ON CONFLICT (tenant_id, challenge_id, membership_id) DO UPDATE SET used = GREATEST(lms.ailab_data_attempt_counters.used, 1)`,
              [t, c.id, m],
            );
          }
        }
      }

      if (security.length > 0 && joins('security', 0.6)) {
        await client.query(
          `INSERT INTO lms.ailab_security_acks (tenant_id, membership_id, rules_version, accepted_at) VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [t, m, SECURITY_RULES_VERSION, day(3)],
        );
        for (const c of security) {
          if (!joins(`sec:${c.id}`, 0.85)) continue;
          if (c.kind === 'flags') {
            const solved = Math.round((PUZZLE_IDS.length * spreadScore(m, `flags:${c.id}`)) / 100);
            for (const [k, puzzle] of PUZZLE_IDS.entries()) {
              if (k >= solved) break;
              const r = await client.query(
                `INSERT INTO lms.ailab_flag_guesses (tenant_id, challenge_id, membership_id, puzzle_id, wrong_count, solved_at, updated_at)
                 VALUES ($1, $2, $3, $4, 0, $5, now()) ON CONFLICT DO NOTHING`,
                [t, c.id, m, puzzle, day(4)],
              );
              out.flagSolves += r.rowCount ?? 0;
            }
            continue;
          }
          const total = 10;
          const score = Math.round(spreadScore(m, `sec:${c.id}`) / 10) * 10;
          const r = await client.query(
            `INSERT INTO lms.ailab_security_attempts (tenant_id, id, challenge_id, membership_id, request_key, answers, results, correct, total, score,
                definition_version, seed_version, created_at)
             SELECT $1, lms.uuid_v7(), $2, $3, $7, '{}'::jsonb, '[]'::jsonb, $4, $5, $6, 1, 1, $8
              WHERE NOT EXISTS (SELECT 1 FROM lms.ailab_security_attempts x WHERE x.tenant_id = $1 AND x.membership_id = $3 AND x.request_key = $7)`,
            [t, c.id, m, score / 10, total, score, demoKey(c.id), day(4)],
          );
          out.securityAttempts += r.rowCount ?? 0;
          if (r.rowCount) {
            await client.query(
              `INSERT INTO lms.ailab_security_attempt_counters (tenant_id, challenge_id, membership_id, used) VALUES ($1, $2, $3, 1)
               ON CONFLICT (tenant_id, challenge_id, membership_id) DO UPDATE SET used = GREATEST(lms.ailab_security_attempt_counters.used, 1)`,
              [t, c.id, m],
            );
          }
        }
      }
    }
    await client.query('COMMIT');
    log(`demo activity: ${JSON.stringify(out)}`);
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}
