import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Started by `pnpm e2e:dev-hosts` (scripts/e2e-dev-hosts.mjs): the SAME hosts and ports as `pnpm dev`.
export default defineConfig({
  ...base,
  testDir: './e2e/devhosts',
  outputDir: './e2e-results/devhosts',
  timeout: 120_000,
});
