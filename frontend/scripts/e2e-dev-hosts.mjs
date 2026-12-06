#!/usr/bin/env node
// The common sign-in through the SAME hosts and ports as `pnpm dev` (docs/adr/0027-common-login.md): http://localhost:5173 (the real Vite dev
// server and its proxy), API on 3000, no APP_PUBLIC_PORT, two-step sign-in required, the demo college seeded. The regular E2E stack uses
// 4173 / 3100 and sets APP_PUBLIC_PORT, which is how a handoff that lost the port went unnoticed. Stop `pnpm dev` first (the ports must be free).
// Usage: node scripts/e2e-dev-hosts.mjs
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DEV_WEB_PORT, FRONTEND, run, withStack } from './stack.mjs';

const isWindows = process.platform === 'win32';
const SLUG = 'demo-nilgiri';
const STATE_DIR = join(FRONTEND, '.e2e-tmp', 'devhosts');

function seed(serviceEnv) {
  console.log('> seeding the demo college (and its second college)');
  rmSync(STATE_DIR, { recursive: true, force: true });
  const done = run(
    'pnpm',
    ['--filter', '@lms/backend', 'exec', 'tsx', 'src/cli/demo.ts', 'seed', '--slug', SLUG],
    { env: { ...serviceEnv, MFA_ENFORCEMENT: 'required', DEMO_STATE_DIR: STATE_DIR } },
  );
  if (done.status !== 0) {
    process.stderr.write(done.stderr ?? '');
    throw new Error('the demo seed failed');
  }
}

let code = 1;
try {
  code = await withStack(
    () => {
      console.log('> running Playwright (dev hosts)');
      const result = spawnSync(
        isWindows ? 'npx.cmd' : 'npx',
        [
          'playwright',
          'test',
          '--config',
          'playwright.devhosts.config.ts',
          ...process.argv.slice(2),
        ],
        {
          cwd: FRONTEND,
          stdio: 'inherit',
          shell: isWindows,
          env: {
            ...process.env,
            E2E_WEB_PORT: String(DEV_WEB_PORT),
            E2E_DEMO_STATE: join(STATE_DIR, `${SLUG}.json`),
          },
        },
      );
      return result.status ?? 1;
    },
    { dev: true, prepare: seed },
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
}
process.exit(code);
