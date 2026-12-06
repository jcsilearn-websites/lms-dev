import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '../support';

// THE COMMON SIGN-IN THROUGH THE HOSTS AND PORTS OF `pnpm dev` (scripts/e2e-dev-hosts.mjs): the main address is http://localhost:5173, a college
// is http://<slug>.localhost:5173. Every demo role signs in at the main address and must land on ITS college's home with the right address (the
// port included) and the right sidebar. The earlier E2E stack used 4173 and set APP_PUBLIC_PORT, so a handoff that dropped the port was never seen.

const PORT = Number(process.env.E2E_WEB_PORT ?? 5173);
const COMMON = `http://localhost:${PORT}`;
const college = (slug: string) => `http://${slug}.localhost:${PORT}`;
const NILGIRI = 'demo-nilgiri';
const COASTAL = 'demo-nilgiri-two';
const mail = (local: string) => `${local}@${NILGIRI}.example`;

interface DemoState {
  password: string;
  adminEmail: string;
  adminTotpSecret: string;
}
const state = () => JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as DemoState;

/** RFC 6238, the code of the NEXT step (the seed's enrolment may have used the current one). */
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

async function commonPassword(page: Page, email: string) {
  await page.goto(`${COMMON}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(state().password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Landed on the college's home: the address (with the port), the welcome line and the sidebar. */
async function landed(
  page: Page,
  slug: string,
  name: string,
  sidebar: { has: string[]; hasNot: string[] },
) {
  await page.waitForURL((url) => url.origin === college(slug) && url.pathname === '/', {
    timeout: 30_000,
  });
  expect(page.url(), 'the address of the college keeps the port').toMatch(
    new RegExp(`^http://${slug}\\.localhost:${PORT}/`),
  );
  expect(page.url()).not.toContain('code=');
  await expect(page.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible({
    timeout: 20_000,
  });
  const nav = page.getByRole('navigation').first();
  for (const label of sidebar.has)
    await expect(nav.getByRole('link', { name: label })).toBeVisible();
  for (const label of sidebar.hasNot) {
    await expect(nav.getByRole('link', { name: label })).toHaveCount(0);
  }
}

const SIDEBAR = {
  admin: {
    has: [
      'Home',
      'Members',
      'Import',
      'Academic setup',
      'College dashboard',
      'Gradebook approvals',
    ],
    hasNot: ['Teaching dashboard'],
  },
  instructor: {
    has: ['Home', 'Teaching dashboard'],
    hasNot: ['Members', 'Import', 'Academic setup', 'Gradebook approvals'],
  },
  learner: {
    has: ['Home'],
    hasNot: ['Teaching dashboard', 'Members', 'Import', 'Academic setup', 'Gradebook approvals'],
  },
};

test('the setup is the one of pnpm dev: the main address and the colleges, with the dev port', () => {
  expect(PORT).toBe(5173);
});

test('institution admin: password, two-step code, then the college', async ({ page }) => {
  const { adminEmail, adminTotpSecret } = state();
  await commonPassword(page, adminEmail);
  await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toBeVisible();
  await page.getByLabel('Code from your authenticator app').fill(totp(adminTotpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await landed(page, NILGIRI, 'Dr. Meena Raghavan', SIDEBAR.admin);
});

test('instructor', async ({ page }) => {
  await commonPassword(page, mail('arjun.nair'));
  await landed(page, NILGIRI, 'Prof. Arjun Nair', SIDEBAR.instructor);
});

test('second instructor', async ({ page }) => {
  await commonPassword(page, mail('farida.sheikh'));
  await landed(page, NILGIRI, 'Dr. Farida Sheikh', SIDEBAR.instructor);
});

test('assistant', async ({ page }) => {
  await commonPassword(page, mail('karthik.iyer'));
  await landed(page, NILGIRI, 'Karthik Iyer', {
    has: ['Home', 'Teaching dashboard'],
    hasNot: ['Members', 'Import', 'Academic setup'],
  });
});

test('learner of one college', async ({ page }) => {
  await commonPassword(page, mail('aditya.menon'));
  await landed(page, NILGIRI, 'Aditya Menon', SIDEBAR.learner);
});

test('the person in both colleges: the picker, then each college in turn', async ({ browser }) => {
  for (const [slug, label] of [
    [NILGIRI, /Nilgiri College/],
    [COASTAL, /Coastal Institute/],
  ] as const) {
    const page = await (await browser.newContext()).newPage();
    await commonPassword(page, mail('ananya.krishnan'));
    await expect(page.getByRole('heading', { name: 'Choose your college' })).toBeVisible();
    await page.getByRole('radio', { name: label }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await landed(page, slug, 'Ananya Krishnan', SIDEBAR.learner);
    await page.context().close();
  }
});

test('the unknown-college page, the handoff error page and "sign in again" keep the port', async ({
  page,
}) => {
  await page.goto(`${college('no-such-college')}/login`);
  const main = page.getByRole('link', { name: /main address/i });
  await expect(main).toHaveAttribute('href', `${COMMON}/login`);
  await main.click();
  await expect(page).toHaveURL(`${COMMON}/login`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  // a code that was never issued: the error page, whose link goes back to the main address with the port
  await page.goto(`${college(NILGIRI)}/auth/handoff?code=${'a'.repeat(43)}#n=${'b'.repeat(43)}`);
  const again = page.getByRole('link', { name: 'Sign in again' });
  await expect(again).toBeVisible();
  await expect(again).toHaveAttribute('href', `${COMMON}/login`);
  expect(page.url()).not.toContain('code=');
  await again.click();
  await expect(page).toHaveURL(`${COMMON}/login`);
});
