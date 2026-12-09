import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { parseEnv, workerEnvSchema } from '../src/config/env';
import { startWorker } from '../src/worker';
import { getTestDatabases } from './support';

const silent = pino({ level: 'silent' });

function env(url?: string) {
  const dbs = getTestDatabases();
  return parseEnv(workerEnvSchema, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_APP_URL: url ?? dbs.appUrl,
    DB_SSL: dbs.ssl,
  });
}

describe('worker lifecycle', () => {
  it('boots, connects to the database and shuts down gracefully (idempotent stop)', async () => {
    const worker = await startWorker(env(), silent);
    // the purges are scheduled: a system job per time slot on the queue
    expect(worker.scheduled).toBe(30); // 29 + ailab.prompt_sweep (step 16 part 2)
    expect(Object.keys(worker.handlers).sort()).toEqual([
      'ailab.prompt_run', // Prompt Arena: one machine-graded run
      'ailab.prompt_sweep', // Prompt Arena: runs whose worker is gone: scheduled
      'ailab.purge', // AI Skills Lab: cache, call log and kept questions: scheduled
      'analytics.rollup', // the dashboard rollups: scheduled
      'assessments.sweep', // auto-submit: scheduled every few seconds
      'auth.purge_tokens',
      'certificates.pdf', // one job per issued certificate: not scheduled
      'certificates.purge_pdfs', // objects of erased holders and revoked certificates: scheduled
      'certificates.revocation_ledger', // revocations written outside the database: scheduled
      'cohorts.refresh', // program and batch numbers that are old: scheduled
      'content.copy', // enqueued by a large copy: not scheduled
      'courses.sync', // queued by database triggers: not scheduled
      'email.purge', // finished outbox rows: scheduled
      'email.send', // one job per outbox row, queued with the event: not scheduled
      'files.purge',
      'gradebook.purge_imports',
      'imports.process', // enqueued by confirm: not scheduled
      'imports.purge',
      'imports.reap',
      'invites.send', // enqueued by the import: not scheduled
      'jobs.purge',
      'leaderboards.refresh', // boards from their change marks, and at a new week: scheduled
      'mfa.reset_run', // approved two-factor resets run, undecided ones expire: scheduled
      'notifications.purge', // read notifications: scheduled
      'notifications.scan', // reminders, digests, summaries: scheduled
      'privacy.erasure_run', // erasures that are due, undecided requests that expired, the ledger: scheduled
      'privacy.export', // one job per "download my data" request, queued with it: not scheduled
      'privacy.purge_exports', // archives past their 7 days: scheduled
      'programs.evaluate_batch', // queued by the batch evaluation: not scheduled
      'questions.bulk', // checks or commits a bulk question import: not scheduled
      'questions.purge_bulk_imports', // unconfirmed imports, old staged rows, uploaded files: scheduled
      'questions.purge_imports',
      'ratelimit.purge', // shared rate-limit windows that ended: scheduled
      'recordings.sweep', // abandoned and erased audio: scheduled
      'rewards.award', // waiting completions become XP: scheduled
      'sessions.purge_dead',
      'skills.rollup', // skill scores from the change marks: scheduled
      'usage.close_months', // freezes the months that ended: scheduled
      'video', // enqueued when an upload is complete: not scheduled
      'video.expire_sources',
      'video.purge',
    ]);
    // the worker's health port asks this: the database answers and the queue loop is alive
    const ready = await worker.ready(60);
    expect(ready).toMatchObject({ ok: true, details: { db: 'up', stopping: false } });
    await worker.stop();
    await worker.stop();
    expect((await worker.ready(60)).ok).toBe(false); // stopping: not ready
  });

  it('fails fast when the database is unreachable', async () => {
    await expect(
      startWorker(env('postgresql://lms_app:x@127.0.0.1:1/postgres'), silent),
    ).rejects.toThrow();
  });
});
