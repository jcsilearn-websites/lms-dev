import { defineConfig, devices } from '@playwright/test';

const RECORDER_SPEC = /24-recording-safety\.spec\.ts/;

// Started by `pnpm e2e` (scripts/e2e.mjs), which prepares the lms_e2e database and starts the API,
// the worker and `vite preview`. The tests run serially: they share one database and one outbox.
export default defineConfig({
  testDir: './e2e/specs',
  outputDir: './e2e-results',
  fullyParallel: false,
  workers: 1,
  retries: 0, // the specs are a serial story on one database: a retry would re-run a step against changed data
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'e2e-report' }]]
    : [['list']],
  use: {
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // a fixed clock-independent look: tests that need the dark theme set it themselves
    colorScheme: 'light',
  },
  // Every spec runs on Chromium. The recording spec runs on Firefox and WebKit too, each with that browser's own fake microphone.
  projects: [
    { name: 'chromium', testIgnore: RECORDER_SPEC, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'recorder-chromium',
      testMatch: RECORDER_SPEC,
      use: {
        ...devices['Desktop Chrome'],
        permissions: ['microphone'],
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
    {
      name: 'recorder-firefox',
      testMatch: RECORDER_SPEC,
      use: {
        ...devices['Desktop Firefox'],
        launchOptions: {
          firefoxUserPrefs: {
            'media.navigator.streams.fake': true,
            'media.navigator.permission.disabled': true,
          },
        },
      },
    },
    {
      name: 'recorder-webkit',
      testMatch: RECORDER_SPEC,
      use: { ...devices['Desktop Safari'], permissions: ['microphone'] },
    },
  ],
});
