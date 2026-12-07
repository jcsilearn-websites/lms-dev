import { readFileSync } from 'node:fs';
import { expect, expectAccessible, originOf, type Page, test } from '../support';

// THE NEWER QUESTION TYPES against the real API and storage: matching, ordering, fill-in, listening, writing and a REAL recording
// made by Chromium's recorder from a fake microphone, which the server checks by its bytes. Then the failure: a blocked microphone.

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);
const password = () =>
  (JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as { password: string })
    .password;

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});

async function openPractice(page: Page, email: string, name: string) {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible({
    timeout: 20_000,
  });
  // the home page may offer "continue where you left off" first: take the course from whichever link it is
  const href = await page
    .locator('main')
    .getByRole('link', { name: /Data Structures/ })
    .first()
    .getAttribute('href');
  await page.goto(`${ORIGIN}${href?.match(/^\/offerings\/[0-9a-f-]+/)?.[0]}`);
  await page.getByRole('link', { name: 'Practice: communication skills' }).click();
  await page.getByRole('button', { name: /^(Start|Start another attempt)$/ }).click();
  await expect(page.getByRole('timer').first()).toBeVisible();
}

const go = (page: Page, position: number) =>
  page
    .getByRole('navigation', { name: 'Questions' })
    .getByRole('button', { name: new RegExp(`^Question ${position},`) })
    .click();

/** The paper is in slot order: matching, ordering, fill-in, listening, writing, speaking. */
async function check(page: Page, label: string) {
  await expectAccessible(page, label);
  const size = page.viewportSize() as { width: number; height: number };
  await page.setViewportSize({ width: 360, height: 780 });
  await expectAccessible(page, `${label} (360px)`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} scrolls sideways at 360px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

test('every newer type is answered, the recording reaches the server, and the result waits for review', async ({
  page,
}) => {
  await openPractice(page, `ananya.krishnan@${SLUG}.example`, 'Ananya Krishnan');

  const matches = page.getByRole('combobox', { name: /^Match for item/ });
  await expect(matches).toHaveCount(2);
  for (const n of [0, 1]) await matches.nth(n).selectOption({ index: 1 });
  await check(page, 'matching');

  await go(page, 2);
  await page
    .getByRole('button', { name: /^Move down:/ })
    .first()
    .click();
  await expect(page.getByText('Moved to position 2 of 3')).toBeAttached();
  await check(page, 'ordering');

  await go(page, 3);
  await page.getByLabel('A stack removes the item added ___').fill('last');

  await go(page, 4);
  const audio = page.getByLabel('Audio for this question');
  await expect(audio).toBeVisible();
  // the browser could read it: it is real audio from real storage, and nothing started it
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState)).toBeGreaterThan(0);
  expect(await audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  await page.getByRole('checkbox', { name: 'A tone' }).check();
  await check(page, 'listening');

  await go(page, 5);
  await page.getByLabel('Your answer').fill('Please review my queue code this week.');
  await expect(page.getByText(/7 words · about 80 expected/)).toBeVisible();

  await go(page, 6);
  await page.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByRole('timer').filter({ hasText: 'of 1:00' })).toBeVisible();
  await expect(page.getByText(/0:0[2-9] of 1:00/)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await expect(page.getByText(/Your recording is saved/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Your recording')).toBeVisible();
  await check(page, 'speaking');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  // a reload keeps the answer: the saved recording can be heard again from the server
  await page.reload();
  await go(page, 6);
  await page.getByRole('button', { name: 'Listen to the saved recording' }).click();
  await expect(page.getByLabel('Your saved recording')).toBeVisible();

  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('You answered every question.')).toBeVisible();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page.getByText('Pending review.')).toBeVisible();
  await expect(page.getByTestId('score')).toHaveCount(0);
  await check(page, 'result waiting for review');
});

test('a blocked microphone is explained and the rest of the exam goes on', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  // a classmate who has not taken the set
  await openPractice(page, `charan.kumar@${SLUG}.example`, 'Charan Kumar');
  await go(page, 6);
  await page.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByRole('alert')).toContainText('The microphone is blocked');
  await go(page, 1);
  await expect(page.getByRole('combobox', { name: /^Match for item/ }).first()).toBeVisible();
});
