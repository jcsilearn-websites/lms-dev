import type { Page } from '@playwright/test';
import { createMember, expect, originOf, signIn, test } from '../support';

// Step 19: every entry of the navigation, for every role, loads without an error answer and without "Could not load".
// Each role has its OWN browser context (a session cookie is one per host, so roles must never share one).

const COLLEGE = 'e2e-one';
const ROLES: { name: string; slug: string; email: string }[] = [
  { name: 'institution admin', slug: COLLEGE, email: `admin@${COLLEGE}.test` },
  { name: 'member with no course', slug: COLLEGE, email: `sweep.member@${COLLEGE}.test` },
  { name: 'platform admin', slug: 'admin', email: 'root@e2e.test' },
];

async function sweep(page: Page, slug: string) {
  const failures: string[] = [];
  page.on('response', async (r) => {
    if (!r.url().includes('/api/') || r.status() < 400 || r.status() === 401) return;
    // a college that has not switched the AI Skills Lab on answers its routes 403 `ailab_disabled`: a stated state, not a fault
    const body = await r.text().catch(() => '');
    if (r.status() === 403 && body.includes('ailab_disabled')) return;
    failures.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.waitForLoadState('networkidle');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const hrefs = await nav
    .getByRole('link')
    .evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).getAttribute('href') ?? ''));
  const unique = [...new Set(hrefs.filter((h) => h.startsWith('/')))];
  expect(unique.length).toBeGreaterThan(0);
  for (const href of unique) {
    await page.goto(`${originOf(slug)}${href}`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Could not load', { exact: false }), href).toHaveCount(0);
    await expect(page.getByText('not available to your account'), href).toHaveCount(0);
  }
  expect(failures, failures.join('\n')).toEqual([]);
}

test.beforeAll(async () => {
  await createMember(COLLEGE, `sweep.member@${COLLEGE}.test`, 'Sweep Member');
});

for (const role of ROLES) {
  test(`every navigation entry loads cleanly for the ${role.name}`, async ({ page }) => {
    await signIn(page, role.slug, role.email);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await sweep(page, role.slug);
  });
}
