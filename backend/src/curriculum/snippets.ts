import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { fences } from './markdown';
import type { Curriculum } from './types';

// Runs the code of the lessons that is marked `runnable` (`pnpm curriculum:snippets`). Python and shell run in an empty temporary directory;
// SQL runs on the TEST database inside a transaction that is always rolled back, so nothing it makes survives and no data is read.

export interface SnippetResult {
  lesson: string;
  index: number;
  language: string;
  verified: 'ran' | 'docs';
  error?: string;
}

/** A lesson's SQL may only make and read its own temporary things. */
const FORBIDDEN_SQL =
  /\b(commit|rollback|grant|revoke|copy|create\s+(role|user|database|schema|extension|function)|alter\s+(role|user|database|system)|drop\s+(role|user|database|schema))\b|\blms\./i;

function runProcess(command: string, args: string[], file: string, code: string): string | null {
  const dir = mkdtempSync(join(tmpdir(), 'curriculum-snippet-'));
  try {
    writeFileSync(join(dir, file), code);
    const r = spawnSync(command, [...args, file], {
      cwd: dir,
      timeout: 15_000,
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', SYSTEMROOT: process.env.SYSTEMROOT ?? '' },
    });
    if (r.error) return r.error.message;
    return r.status === 0 ? null : (r.stderr || `exit ${r.status}`).trim().slice(-600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The test database of the first worker is used when the base name itself was never created (the test setup makes only <name>_N). */
async function connect(url: string): Promise<pg.Client> {
  const open = async (connectionString: string) => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    return client;
  };
  try {
    return await open(url);
  } catch (err) {
    if ((err as { code?: string }).code !== '3D000') throw err;
    const u = new URL(url);
    u.pathname = `${u.pathname}_1`;
    return open(u.toString());
  }
}

export async function runSnippets(
  c: Curriculum,
  opts: { sqlUrl: string | undefined; only?: string | undefined; python?: string },
): Promise<SnippetResult[]> {
  const python = opts.python ?? (process.platform === 'win32' ? 'python' : 'python3');
  const out: SnippetResult[] = [];
  let client: pg.Client | null = null;
  try {
    for (const lesson of c.lessons.values()) {
      if (opts.only && lesson.courseCode !== opts.only) continue;
      for (const [index, f] of fences(lesson.body).entries()) {
        if (f.marker === 'docs') {
          out.push({ lesson: lesson.id, index, language: f.language, verified: 'docs' });
          continue;
        }
        if (f.marker !== 'runnable') continue;
        let error: string | null = null;
        if (f.language === 'python') {
          error = runProcess(python, ['-I'], 'snippet.py', f.code);
        } else if (f.language === 'sh') {
          error = runProcess(
            'bash',
            ['--noprofile', '--norc'],
            'snippet.sh',
            `set -eu\n${f.code}\n`,
          );
        } else if (f.language === 'sql') {
          if (!opts.sqlUrl) error = 'no TEST_DATABASE_URL to run SQL on';
          else if (FORBIDDEN_SQL.test(f.code)) error = 'this statement is not allowed in a snippet';
          else {
            if (!client) {
              client = await connect(opts.sqlUrl);
            }
            await client.query('BEGIN');
            try {
              await client.query('SET LOCAL search_path = pg_temp, public');
              await client.query("SET LOCAL statement_timeout = '10s'");
              await client.query(f.code);
            } catch (err) {
              error = (err as Error).message;
            } finally {
              await client.query('ROLLBACK');
            }
          }
        } else error = `a ${f.language} block cannot be runnable`;
        out.push({
          lesson: lesson.id,
          index,
          language: f.language,
          verified: 'ran',
          ...(error ? { error } : {}),
        });
      }
    }
  } finally {
    await client?.end();
  }
  return out;
}
