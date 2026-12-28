import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, HOME_HEADING, originOf, type Page, test } from '../support';

// (Named zz- so it runs LAST: it signs the administrator in with a one-time code, and a code of an earlier 30 s step than the last accepted one is refused, which would break the demo-roles administrator test.)
// Every AI Skills Lab page, learner and staff, of the demo college WITH its demo activity, in light mode at 1280 px: the screenshots of
// docs/ui-review/ailab/ (docs/ailab-demo.md). The demo seed runs `ailab:seed` and `ailab:seed --demo-activity` first (scripts/e2e-demo.mjs).
// No model is called here (the stack uses the mock provider), so the pages that need an answer are shown as they open.

test.use({ colorScheme: 'light', viewport: { width: 1280, height: 800 } });

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);
const OUT = join(process.cwd(), '..', 'docs', 'ui-review', 'ailab');

interface DemoState {
  password: string;
  adminEmail: string;
  adminTotpSecret: string;
}
const state = () => JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as DemoState;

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

async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForLoadState('networkidle');
  // a window as tall as the page: a sticky bar or sidebar is then where a reader would see it, not across the middle of the picture
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  // the page itself never scrolls sideways on a phone or a tablet (a wide table scrolls inside its own region)
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), {
        message: `${name} scrolls sideways at ${width} px`,
      })
      .toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(size);
}

/** hrefs of the challenge links of a list page, in order */
async function challengeLinks(page: Page, prefix: string): Promise<string[]> {
  const hrefs = await page
    .locator('main a[href]')
    .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''));
  return [
    ...new Set(
      hrefs.filter(
        (h) => h.startsWith(`${prefix}/`) && h.split('/').length === prefix.split('/').length + 1,
      ),
    ),
  ];
}

test('learner: every lab page', async ({ page }) => {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(`ananya.krishnan@${SLUG}.example`);
  await page.getByLabel('Password').fill(state().password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });

  await page.goto(`${ORIGIN}/ailab`);
  await expect(page.getByRole('heading', { name: 'AI Skills Lab' }).first()).toBeVisible();
  await shot(page, 'learner-01-lab-home-progress-cards');

  await page.goto(`${ORIGIN}/ailab/llm`);
  await expect(page.locator('main h1').first()).toBeVisible();
  await shot(page, 'learner-02-llm-rag-lab');

  for (const [path, label] of [
    ['/ailab/prompt', 'prompt-arena'],
    ['/ailab/data', 'data-retail-sales'],
    ['/ailab/security', 'security-lab'],
  ] as const) {
    await page.goto(`${ORIGIN}${path}`);
    await expect(page.locator('main h1').first()).toBeVisible();
    // the Security Lab asks for its rules of engagement first (once per member)
    if (path === '/ailab/security') {
      const rules = page.getByLabel(/I have read these rules/);
      const first = page.getByRole('link', { name: /^Open / }).first();
      await expect(rules.or(first)).toBeVisible();
      if (await rules.isVisible()) {
        await rules.check();
        await page.getByRole('button', { name: 'Accept and continue' }).click();
        await expect(first).toBeVisible();
      }
    }
    await shot(page, `learner-${label}`);
    const links = await challengeLinks(page, path);
    let n = 0;
    for (const href of links.slice(0, 4)) {
      n++;
      await page.goto(`${ORIGIN}${href}`);
      await expect(page.locator('main h1').first()).toBeVisible();
      await shot(page, `learner-${label}-challenge-${n}`);
    }
  }
});

test('administrator: the staff pages and the HOD view', async ({ page }) => {
  const { adminEmail, adminTotpSecret, password } = state();
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Code from your authenticator app').fill(totp(adminTotpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });

  for (const [path, label] of [
    ['/ailab', 'staff-01-lab-home'],
    ['/ailab/manage', 'staff-02-manage'],
    ['/ailab/manage/summary', 'staff-03-lab-summary-hod-view'],
    ['/ailab/manage/prompt', 'staff-04-manage-prompt-arena'],
    ['/ailab/manage/data', 'staff-05-manage-data-challenges'],
    ['/ailab/manage/security', 'staff-06-manage-security-lab'],
  ] as const) {
    await page.goto(`${ORIGIN}${path}`);
    await expect(page.locator('main h1').first()).toBeVisible();
    await shot(page, label);
  }
});
