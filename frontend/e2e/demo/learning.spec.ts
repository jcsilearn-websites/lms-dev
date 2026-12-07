import { readFileSync } from 'node:fs';
import { expect, expectAccessible, originOf, type Page, test } from '../support';

// THE LEARNER'S TRAINING SCREENS on the demo college, against the real API: the happy path of each, the main refusals (a program
// that is not yours, a certificate number that does not exist), and axe on every screen in light, dark and at 360 px.

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);
const password = () =>
  (JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as { password: string })
    .password;

async function signInAsLearner(page: Page) {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(`ananya.krishnan@${SLUG}.example`);
  await page.getByLabel('Password').fill(password());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Ananya Krishnan' })).toBeVisible({
    timeout: 20_000,
  });
}

/** axe in light, dark and at the width of a small phone, where nothing may scroll sideways */
async function checkScreen(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  await expectAccessible(page, label);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, `${label} (dark)`);
  await page.emulateMedia({ colorScheme: 'light' });
  const size = page.viewportSize() as { width: number; height: number };
  await page.setViewportSize({ width: 360, height: 780 });
  await expectAccessible(page, `${label} (360px)`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} scrolls sideways at 360px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

const heading = (page: Page, name: string) =>
  expect(page.getByRole('heading', { name }).first()).toBeVisible();

test('program, skills, suggestions and a locked unit', async ({ page }) => {
  await signInAsLearner(page);
  await page.goto(`${ORIGIN}/learn`);
  await heading(page, 'My programs');
  await checkScreen(page, 'my programs');
  await page.getByRole('link', { name: 'Industry readiness certificate' }).click();
  await heading(page, 'Industry readiness certificate');
  await expect(page.getByRole('progressbar', { name: 'Communication score' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start the placement test' })).toBeVisible();
  await expect(page.getByText('Locked: Score 100% in "Unit test 1" first').first()).toBeVisible();
  await checkScreen(page, 'one program');
});

test('achievements, leaderboards and the name choice', async ({ page }) => {
  await signInAsLearner(page);
  await page.goto(`${ORIGIN}/learn/achievements`);
  await expect(page.getByText(/Forgiven by the grace rule/)).toBeVisible();
  await expect(page.getByText('First step')).toBeVisible();
  await checkScreen(page, 'achievements');

  await page.goto(`${ORIGIN}/learn/leaderboards`);
  await expect(page.getByText(/Your rank: \d+/)).toBeVisible();
  await page.getByRole('button', { name: 'All time' }).click();
  // you always see yourself; classmates who have not chosen to be named are anonymous
  await expect(page.getByRole('cell', { name: 'Ananya Krishnan (you)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Anonymous learner' }).first()).toBeVisible();
  const toggle = page.getByRole('checkbox', { name: 'Show my name on leaderboards' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByText('Your name is now shown.')).toBeVisible();
  await page.reload();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(page.getByText('Your name is now hidden.')).toBeVisible();
  await checkScreen(page, 'leaderboards');
});

test('certificate: download, link, and the public check of a good and a wrong number', async ({
  page,
  browser,
}) => {
  await signInAsLearner(page);
  await page.goto(`${ORIGIN}/learn/certificates`);
  await heading(page, 'Industry readiness certificate');
  await checkScreen(page, 'certificates');
  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download PDF for Industry readiness certificate' })
    .click();
  expect((await download).suggestedFilename()).toMatch(/^certificate-.*\.pdf$/);
  const href = await page.locator('main a[href*="/verify/"]').getAttribute('href');
  const path = new URL(href as string).pathname;

  // somebody who is not signed in
  const context = await browser.newContext();
  const anyone = await context.newPage();
  await anyone.goto(`${ORIGIN}${path}`);
  await heading(anyone, 'Certificate check');
  await expect(anyone.getByText('This certificate is valid')).toBeVisible();
  await expect(anyone.getByText('Ananya Krishnan')).toBeVisible();
  await checkScreen(anyone, 'public check');
  await anyone.goto(`${ORIGIN}/verify/AAAA-AAAA-AAAA-AAAA-A`);
  await expect(anyone.getByText('No certificate was found')).toBeVisible();
  await expect(anyone.getByText('Ananya Krishnan')).toHaveCount(0);
  await context.close();
});

test('a program that is not yours says so and offers the way home', async ({ page }) => {
  await signInAsLearner(page);
  await page.goto(`${ORIGIN}/learn/programs/00000000-0000-7000-8000-000000000000`);
  await expect(page.getByRole('link', { name: 'Go to the home page' })).toBeVisible();
});
