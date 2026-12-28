import type { Page } from '@playwright/test';
import {
  expect,
  expectAccessible,
  expectLogo,
  originOf,
  signInAsAdmin,
  signInAsPlatformAdmin,
  test,
} from '../support';

// The JCS iLearn brand where it must be seen: the sign-in page (on a college and on the platform), the top bar (wide and on a phone),
// the favicon; and the sign-in page itself at 1280 px and 360 px, light and dark.

const COLLEGE = 'e2e-one';

/** Opens the college's sign-in page and waits until its name is on it (earlier specs rename the college, so it is asked for). */
async function openSignIn(page: Page) {
  const info = page.waitForResponse((r) => r.url().endsWith('/api/tenant/info'));
  await page.goto(`${originOf(COLLEGE)}/login`);
  const { displayName } = (await (await info).json()) as { displayName: string };
  await expect(page.getByRole('main').getByText(displayName, { exact: true })).toBeVisible();
}

for (const width of [1280, 360] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`sign-in page at ${width} px, ${scheme}: logo, a usable form, accessible`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 360 ? 780 : 800 });
      await page.emulateMedia({ colorScheme: scheme });
      await openSignIn(page);
      await expectLogo(page.locator('.auth-stage'), 'the sign-in page');
      await expect(page.locator('.auth-stage')).toBeVisible();
      // the whole form is on the first screen
      for (const control of [
        page.getByLabel('Email'),
        page.getByLabel('Password'),
        page.getByRole('button', { name: 'Sign in', exact: true }),
      ]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await expectAccessible(page, `sign-in ${width} ${scheme}`);
    });
  }
}

test('the sign-in logo is the original file, on the light surface, with no filter', async ({
  page,
}) => {
  await openSignIn(page);
  const logo = page.locator('.auth-stage').getByRole('img', { name: 'JCS iLearn', exact: true });
  await expect(logo).toHaveAttribute('src', '/brand/jcs-ilearn.png');
  expect(await logo.evaluate((el) => (el as HTMLImageElement).srcset)).toContain(
    '/brand/jcs-ilearn@2x.png',
  );
  // the original is in the repo; the served copy has its dimensions (optimised, same pixels)
  expect(await logo.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(323);
  for (const gone of ['jcs-ilearn-dark.png', 'mark-dark.png']) {
    const type = await page.evaluate(
      async (u) => (await fetch(u)).headers.get('content-type') ?? '',
      `/brand/${gone}`,
    );
    expect(type, gone).not.toContain('image/png');
  }
});

test('the sign-in page asks for an email and a password only, with nothing about choosing a college', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSignIn(page);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(main.locator('input')).toHaveCount(2);
  await expect(main.locator('select, [role="combobox"], [role="radio"]')).toHaveCount(0);
  await expect(page.getByText(/choose|select (your|a) college|step \d of \d/i)).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);
  const password = page.getByLabel('Password');
  await expect(password).toHaveAttribute('type', 'password');
  await main.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await main.getByRole('button', { name: 'Hide', exact: true }).click();
  await expect(password).toHaveAttribute('type', 'password');
});

test('the sign-in layout: two halves on a wide screen, the form first on a phone, the form always light', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSignIn(page);
  const form = page.locator('.auth-form-col');
  const statement = page.getByRole('complementary', { name: 'About JCS iLearn' });
  const f = await form.boundingBox();
  const a = await statement.boundingBox();
  expect(Math.abs((f?.width ?? 0) - (a?.width ?? -1))).toBeLessThanOrEqual(2);
  expect((a?.x ?? 0) > (f?.x ?? 0)).toBe(true);
  await expect(statement.getByRole('img')).toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  const bg = await page
    .locator('.auth-stage')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(255, 255, 255)');
  await page.setViewportSize({ width: 360, height: 780 });
  const small = await form.boundingBox();
  const below = await statement.boundingBox();
  expect((below?.y ?? 0) >= (small?.y ?? 0) + (small?.height ?? 0) - 1).toBe(true);
});

test('the platform sign-in page shows the logo', async ({ page }) => {
  await page.goto(`${originOf('admin')}/login`);
  await expectLogo(page.locator('.auth-stage'), 'the platform sign-in page');
});

test('the logo in the app is the unfiltered original on a white plate in the top bar, light and dark', async ({
  page,
  browser,
}) => {
  await signInAsAdmin(page, COLLEGE);
  const bar = page.getByRole('banner');
  await expectLogo(bar, 'the light top bar');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expectLogo(bar, 'the dark top bar');

  await page.setViewportSize({ width: 360, height: 780 });
  await expectLogo(bar, 'the phone top bar');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();

  const platform = await (await browser.newContext()).newPage();
  await signInAsPlatformAdmin(platform);
  await expectLogo(platform.getByRole('banner'), 'the platform top bar');
  await platform.context().close();
});

test('the favicon and the app icons are served', async ({ page }) => {
  await page.goto(`${originOf(COLLEGE)}/login`);
  const hrefs = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((l) => l.getAttribute('href') ?? ''));
  expect(hrefs.length).toBeGreaterThanOrEqual(3);
  for (const href of hrefs) {
    const loaded = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth > 0;
    }, href);
    expect(loaded, href).toBe(true);
  }
});
