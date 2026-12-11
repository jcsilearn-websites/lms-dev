import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Started by `pnpm e2e:demo` (scripts/e2e-demo.mjs), which seeds the demo college first.
export default defineConfig({
  ...base,
  testDir: './e2e/demo',
  outputDir: './e2e-results/demo',
  timeout: 120_000,
  // the curriculum spec needs the professional track installed: it is its own, second pass (scripts/e2e-demo.mjs). The
  // ignore sits on the project because a project's own testIgnore would override one set here
  projects: (base.projects ?? [])
    .filter((p) => p.name === 'chromium')
    .map((p) => ({
      ...p,
      testIgnore: process.env.E2E_CURRICULUM ? [] : ['**/curriculum.spec.ts'],
    })),
});
