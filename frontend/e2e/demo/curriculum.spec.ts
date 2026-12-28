import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, expectAccessible, HOME_HEADING, originOf, type Page, test } from '../support';

// THE PROFESSIONAL TRACK in a browser (docs/curriculum): run by scripts/e2e-demo.mjs in a SECOND pass, after the curriculum
// was installed into the demo college with its demo activity. A learner opens the career path, a lesson and a quiz; the
// administrator opens the curriculum view.

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);

const state = () =>
  JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as {
    password: string;
    adminEmail: string;
    adminTotpSecret: string;
  };

/** RFC 6238, the code of the NEXT step (the server accepts one step either way, and only a later one than the last). */
function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + 1));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac[19] as number) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function signInAs(page: Page, email: string) {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(state().password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function narrow(page: Page, label: string) {
  const size = page.viewportSize() as { width: number; height: number };
  await page.setViewportSize({ width: 360, height: 780 });
  await expectAccessible(page, `${label} at 360 px`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `sideways scroll on ${label}`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

test('learner: the career path, a lesson with code and a module quiz', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signInAs(page, `ananya.krishnan@${SLUG}.example`);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });

  await page.goto(`${ORIGIN}/ailab/path`);
  await expect(page.getByRole('heading', { name: 'My career path' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Next step' })).toBeVisible();
  await expectAccessible(page, 'career path');
  await narrow(page, 'career path');

  // the first level of the first domain: its modules, then the first lesson
  const first = page.locator('main details').first();
  await first.locator('summary').click();
  const lesson = await first.getByRole('link', { name: /^Lesson:/ }).first();
  const lessonHref = (await lesson.getAttribute('href')) as string;
  const quizHref = (await first
    .getByRole('link', { name: /^Quiz:/ })
    .first()
    .getAttribute('href')) as string;
  await lesson.click();
  await expect(page.locator('main pre').first()).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(lessonHref);
  await expectAccessible(page, 'lesson');
  await narrow(page, 'lesson');

  await page.goto(`${ORIGIN}${quizHref}`);
  await page.getByRole('button', { name: /^(Start|Start another attempt)$/ }).click();
  await expect(page.getByRole('navigation', { name: 'Questions' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('administrator: the curriculum view', async ({ page }) => {
  const { adminEmail, adminTotpSecret } = state();
  await signInAs(page, adminEmail);
  await page.getByLabel('Code from your authenticator app').fill(totp(adminTotpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });

  await page.goto(`${ORIGIN}/training/curriculum`);
  await expect(page.getByRole('heading', { name: 'Curriculum', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Programme outcomes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  await expectAccessible(page, 'curriculum');
  await narrow(page, 'curriculum');
});
