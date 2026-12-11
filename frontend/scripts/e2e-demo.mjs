#!/usr/bin/env node
// The DEMO COLLEGE in a real browser (docs/demo-walkthrough.md): a freshly reset lms_e2e database, `pnpm demo:seed` run while
// nothing else is running (a worker would take the administrator's set-up e-mail), then the stack, and every demo role signs in
// and loads its main screens (e2e/demo). All of them use the instance where two-step sign-in is REQUIRED, as the demo does.
// Usage: node scripts/e2e-demo.mjs   (E2E_SKIP_BUILD=1 reuses dist/)
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND, MFA_WEB_PORT, run, withStack } from './stack.mjs';

const isWindows = process.platform === 'win32';
const SLUG = 'demo-e2e';
const STATE_DIR = join(FRONTEND, '.e2e-tmp', 'demo');

let services = {};

/** The professional track with its demo activity, for the second pass: the first one sees the college as the seed left it. */
function installCurriculum() {
  console.log('> installing the professional track into the demo college');
  const done = run(
    'pnpm',
    [
      '--filter',
      '@lms/backend',
      'run',
      'curriculum:pro:install',
      '--slug',
      SLUG,
      '--demo-activity',
    ],
    { env: services },
  );
  if (done.status !== 0) {
    process.stderr.write(`${done.stdout ?? ''}${done.stderr ?? ''}`);
    throw new Error('the curriculum install failed');
  }
}

function seed(serviceEnv) {
  services = serviceEnv;
  console.log('> seeding the demo college');
  rmSync(STATE_DIR, { recursive: true, force: true });
  const done = run(
    'pnpm',
    ['--filter', '@lms/backend', 'exec', 'tsx', 'src/cli/demo.ts', 'seed', '--slug', SLUG],
    { env: { ...serviceEnv, MFA_ENFORCEMENT: 'required', DEMO_STATE_DIR: STATE_DIR } },
  );
  // the command prints the sign-in secrets: they stay out of the log
  if (done.status !== 0) {
    process.stderr.write(done.stderr ?? '');
    throw new Error('the demo seed failed');
  }
  // the AI Skills Lab: switched on with its sample content, plus the synthetic activity of the demo learners (no model call)
  for (const extra of [[], ['--demo-activity']]) {
    const lab = run(
      'pnpm',
      [
        '--filter',
        '@lms/backend',
        'exec',
        'tsx',
        'src/cli/ailab-seed.ts',
        '--slug',
        SLUG,
        ...extra,
      ],
      { env: serviceEnv },
    );
    if (lab.status !== 0) {
      process.stderr.write(`${lab.stdout ?? ''}${lab.stderr ?? ''}`);
      throw new Error('the AI Skills Lab seed failed');
    }
  }
}

let code = 1;
try {
  code = await withStack(
    () => {
      console.log('> running Playwright (demo)');
      const playwright = (args, extra) =>
        spawnSync(
          isWindows ? 'npx.cmd' : 'npx',
          ['playwright', 'test', '--config', 'playwright.demo.config.ts', ...args],
          {
            cwd: FRONTEND,
            stdio: 'inherit',
            shell: isWindows,
            env: {
              ...process.env,
              E2E_WEB_PORT: String(MFA_WEB_PORT),
              E2E_DEMO_STATE: join(STATE_DIR, `${SLUG}.json`),
              ...extra,
            },
          },
        ).status ?? 1;
      const asked = process.argv.slice(2);
      const first = playwright(asked, {});
      // a run of named specs stays what it was asked for
      if (first !== 0 || asked.length > 0) return first;
      installCurriculum();
      return playwright(['curriculum.spec'], { E2E_CURRICULUM: '1' });
    },
    { mfa: true, prepare: seed },
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
}
process.exit(code);
