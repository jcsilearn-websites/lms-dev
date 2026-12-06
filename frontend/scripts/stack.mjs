#!/usr/bin/env node
// The real stack on local PostgreSQL, for the E2E suite, Lighthouse and the screenshots:
//   1. prepare the dedicated database lms_e2e (guarded; created, migrated, TRUNCATEd and seeded
//      before every run; it is never lms_dev or a unit-test database),
//   2. build the SPA and serve it with scripts/serve.mjs (compression, SPA fallback, /api proxy),
//   3. start the API and the worker on their own ports with MAILER=file (the invite and reset links go
//      to a git-ignored JSONL outbox the tests read),
//   4. call `run(info)`, then stop everything.
// Ports differ from the dev servers (web 4173, API 3100): a running `pnpm dev` is not disturbed.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';

export const FRONTEND = join(import.meta.dirname, '..');
export const ROOT = join(FRONTEND, '..');
export const WEB_PORT = 4173;
export const API_PORT = 3100;
const STATIC_WEB_PORT = WEB_PORT;
const STATIC_API_PORT = API_PORT;
/** the ports of `pnpm dev` */
export const DEV_WEB_PORT = 5173;
export const DEV_API_PORT = 3000;

async function portInUse(port) {
  for (const host of ['127.0.0.1', '::1']) {
    const busy = await new Promise((resolve) => {
      const socket = net.connect({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
    });
    if (busy) return true;
  }
  return false;
}
/** the second instance of the two-factor spec: the same database and build, with MFA_ENFORCEMENT=required */
export const MFA_WEB_PORT = 4175;
const MFA_API_PORT = 3101;
export const MAIL_FILE = join(ROOT, '.mail', 'e2e-outbox.jsonl');
const isWindows = process.platform === 'win32';

export function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, shell: isWindows, encoding: 'utf8', ...opts });
}

/**
 * Starts the stack, runs `fn({ webPort, apiPort, mailFile, password })`, stops the stack. Returns fn's result.
 * `prepare(serviceEnv)` runs after the database is ready and BEFORE any service starts (data that must be made while no
 * worker is claiming jobs: the demo college).
 */
export async function withStack(fn, { extraMembers = 0, mfa = false, prepare, dev = false } = {}) {
  // `dev`: the SAME hosts and ports as `pnpm dev` (web = the Vite dev server on 5173, API 3000), no APP_PUBLIC_PORT (a developer's .env has
  // none: a link or a redirect that needs the port must get it from the request), two-step sign-in as in the product's default. The
  // other mode uses 4173 / 3100 and sets APP_PUBLIC_PORT, which HID a missing port in the common sign-in handoff.
  const WEB_PORT = dev ? DEV_WEB_PORT : STATIC_WEB_PORT;
  const API_PORT = dev ? DEV_API_PORT : STATIC_API_PORT;
  if (dev) {
    for (const port of [DEV_WEB_PORT, DEV_API_PORT]) {
      if (await portInUse(port)) {
        throw new Error(
          `port ${port} is in use: stop \`pnpm dev\` before the dev-hosts run (it must use the real dev ports)`,
        );
      }
    }
  }
  // ---- 1. database
  console.log('> preparing the E2E database (lms_e2e)');
  const prep = run('pnpm', ['--filter', '@lms/backend', 'exec', 'tsx', 'test/e2e-prepare.ts'], {
    env: { ...process.env, E2E_EXTRA_MEMBERS: String(extraMembers) },
  });
  process.stdout.write((prep.stdout ?? '').replace(/^E2E_ENV .*$/m, ''));
  if (prep.status !== 0) {
    process.stderr.write(prep.stderr ?? '');
    console.error('E2E database preparation failed (the guard refuses unsafe databases)');
    process.exit(1);
  }
  const line = (prep.stdout ?? '').split('\n').find((l) => l.startsWith('E2E_ENV '));
  if (!line) throw new Error('e2e-prepare printed no E2E_ENV line');
  const db = JSON.parse(line.slice('E2E_ENV '.length));

  // ---- mail outbox: empty before every run
  mkdirSync(join(ROOT, '.mail'), { recursive: true });
  writeFileSync(MAIL_FILE, '');

  // ---- 2. build
  if (!dev && !process.env.E2E_SKIP_BUILD) {
    console.log('> building the SPA');
    const build = run('pnpm', ['--filter', '@lms/frontend', 'exec', 'vite', 'build'], {
      stdio: 'inherit',
    });
    if (build.status !== 0) process.exit(1);
  }

  // ---- 3. services
  const serviceEnv = {
    ...process.env,
    NODE_ENV: 'development',
    PORT: String(API_PORT),
    HOST: '127.0.0.1',
    DATABASE_URL: db.ownerUrl,
    DATABASE_APP_URL: db.appUrl,
    DB_SSL: db.ssl,
    APP_BASE_DOMAIN: 'localhost',
    ...(dev ? {} : { APP_PUBLIC_PORT: String(WEB_PORT) }),
    EMAIL_PROVIDER: 'file',
    MAIL_FILE,
    EMAIL_FROM_DEFAULT: 'no-reply@notify.localhost',
    // notifications (step 13): the scan for reminders and digests every few seconds, so a spec does not wait minutes
    NOTIFY_SCAN_SECONDS: '5',
    LOG_LEVEL: 'warn',
    // one machine, one IP, many sign-ins: the in-memory limits would otherwise get in the way
    RATE_LIMIT_MAX: '100000',
    RATE_LIMIT_LOGIN_PER_IP: '1000',
    RATE_LIMIT_LOGIN_FAILURES_PER_IP: '1000',
    RATE_LIMIT_AUTH_PER_IP: '1000',
    RATE_LIMIT_LOGIN_PER_EMAIL: '1000',
    // the default is `required`: the specs, Lighthouse, the screenshots and the load-test smoke sign administrators in with a
    // password alone. A SECOND API instance with `required` serves the two-factor spec (20-mfa.spec.ts).
    MFA_ENFORCEMENT: dev ? 'required' : 'off',
    TENANT_CACHE_TTL_MS: '500',
    // the worker polls fast so the import test does not wait for the idle back-off
    JOB_POLL_INTERVAL_MS: '200',
    JOB_POLL_MAX_INTERVAL_MS: '500',
    INVITE_RATE_PER_SECOND: '50',
    // course files: a throwaway directory next to the mail outbox, a fake signing key (the API and the worker share both)
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: join(FRONTEND, '.e2e-tmp', 'storage'),
    STORAGE_SIGNING_SECRET: 'e2e-only-signing-secret-0123456789abcdef',
    // video lessons: ffmpeg from the PATH (development and CI only), a scratch directory, small chunks so even a
    // short clip is uploaded in several requests, and playback links that expire quickly (the expiry test waits)
    VIDEO_PROVIDER: 'local',
    VIDEO_WORK_DIR: join(FRONTEND, '.e2e-tmp', 'video-work'),
    VIDEO_UPLOAD_CHUNK_BYTES: '65536',
    // E2E_VIDEO_TTL: the load-test runs keep the production lifetime (7200 s) instead
    VIDEO_PLAYBACK_TTL_SECONDS: process.env.E2E_VIDEO_TTL ?? '20',
    // assessments: a short grace after the deadline and a fast sweeper, so the auto-submit test does not wait long
    ASSESSMENT_SAVE_GRACE_SECONDS: '3',
    ASSESSMENT_SWEEP_SECONDS: '2',
    // analytics (step 12): the rollup refresh every few seconds so the dashboards fill within a test
    ANALYTICS_ROLLUP_SECONDS: '5',
  };
  if (prepare) prepare(serviceEnv);

  const children = [];
  function start(name, cmd, args, shell = isWindows, env = serviceEnv) {
    // shell:false for node itself: its path may contain spaces (C:\Program Files\nodejs)
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env,
      shell,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(`[${name}] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[${name}] ${d}`));
    children.push(child);
    return child;
  }
  function stopAll() {
    for (const c of children) {
      if (!c.pid) continue;
      if (isWindows)
        spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else c.kill('SIGTERM');
    }
  }
  process.on('SIGINT', () => {
    stopAll();
    process.exit(130);
  });

  async function waitFor(url, label, ms = 60_000) {
    const deadline = Date.now() + ms;
    for (;;) {
      try {
        const res = await fetch(url);
        if (res.status < 500) return;
      } catch {
        // not up yet
      }
      if (Date.now() > deadline) throw new Error(`${label} did not start within ${ms / 1000}s`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  let result;
  try {
    console.log('> starting the API, the worker and the web server');
    start('api', 'pnpm', ['--filter', '@lms/backend', 'exec', 'tsx', 'src/server.ts']);
    start('worker', 'pnpm', ['--filter', '@lms/backend', 'exec', 'tsx', 'src/worker.ts']);
    if (dev) {
      // the real development server, as `pnpm dev` starts it: its proxy keeps the Host header (vite.config.ts)
      start('web', 'pnpm', ['--filter', '@lms/frontend', 'exec', 'vite'], isWindows, {
        ...serviceEnv,
        VITE_DEV_API_TARGET: `http://127.0.0.1:${API_PORT}`,
      });
    } else {
      start(
        'web',
        process.execPath,
        [
          join(FRONTEND, 'scripts', 'serve.mjs'),
          '--port',
          String(WEB_PORT),
          '--api',
          `http://127.0.0.1:${API_PORT}`,
        ],
        false,
      );
    }
    if (mfa) {
      // an API where administrators MUST use two-step sign-in, behind its own web server (cookies of the two never meet:
      // every browser context of the spec talks to one of them only). The one worker serves both.
      start(
        'api-mfa',
        'pnpm',
        ['--filter', '@lms/backend', 'exec', 'tsx', 'src/server.ts'],
        isWindows,
        {
          ...serviceEnv,
          PORT: String(MFA_API_PORT),
          MFA_ENFORCEMENT: 'required',
        },
      );
      start(
        'web-mfa',
        process.execPath,
        [
          join(FRONTEND, 'scripts', 'serve.mjs'),
          '--port',
          String(MFA_WEB_PORT),
          '--api',
          `http://127.0.0.1:${MFA_API_PORT}`,
        ],
        false,
      );
      await waitFor(`http://127.0.0.1:${MFA_API_PORT}/health/live`, 'the two-factor API');
      await waitFor(`http://127.0.0.1:${MFA_WEB_PORT}/`, 'the two-factor web server');
    }
    await waitFor(`http://127.0.0.1:${API_PORT}/health/live`, 'the API');
    await waitFor(`http://127.0.0.1:${WEB_PORT}/`, 'the web server');
    await new Promise((r) => setTimeout(r, 1500)); // the worker has no port: give it a moment

    result = await fn({
      webPort: WEB_PORT,
      apiPort: API_PORT,
      mailFile: MAIL_FILE,
      password: db.password,
    });
  } catch (err) {
    stopAll();
    throw err;
  }
  stopAll();
  return result;
}
