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

// The JCS iLearn brand where it must be seen: the sign-in page (on a college and on the platform), the top of the sidebar (wide,
// collapsed, and in the phone's menu), the favicon; and the sign-in page itself, with its picture, at 1280 px and 360 px, light and dark.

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

test('the sign-in layout: no audience selector, logo at the top of the form and not on the picture, equal heights', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSignIn(page);
  const aside = page.locator('.auth-aside');
  const form = page.locator('.auth-form-col');
  await expect(aside).toBeVisible();
  await expect(page.getByRole('button', { name: 'Faculty', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Administrator', exact: true })).toHaveCount(0);
  await expect(page.getByText('Show the sign-in for')).toHaveCount(0);
  await expect(aside.getByRole('img', { name: 'JCS iLearn' })).toHaveCount(0);
  await expect(form.getByRole('img', { name: 'JCS iLearn' })).toBeVisible();
  const logoBox = await form.getByRole('img', { name: 'JCS iLearn' }).boundingBox();
  const heading = await form.getByRole('heading', { level: 1 }).boundingBox();
  expect(logoBox && heading && logoBox.y < heading.y).toBe(true);
  const a = await aside.boundingBox();
  const f = await form.boundingBox();
  const shell = await page.locator('.auth-shell').boundingBox();
  expect(Math.abs((f?.height ?? 0) - (shell?.height ?? -1))).toBeLessThanOrEqual(2);
  expect(Math.abs((a?.height ?? 0) + 24 - (shell?.height ?? -1))).toBeLessThanOrEqual(2);
  await expect(page.locator('video')).toHaveCount(0);
  // the form side is white in every theme
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  const bg = await page
    .locator('.auth-shell')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(255, 255, 255)');
  // a phone: no picture, the logo above the form
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.locator('.auth-aside')).toHaveCount(0);
  await expect(page.locator('.auth-form').getByRole('img', { name: 'JCS iLearn' })).toBeVisible();
});

test('the slideshow advances by itself, the dots jump, hovering pauses it', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSignIn(page);
  const dots = page.locator('.auth-aside').getByRole('button', { name: /^Show photo \d of \d$/ });
  const count = await dots.count();
  expect(count).toBeGreaterThanOrEqual(5);
  await expect(dots.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await page.clock.fastForward(5200);
  await expect(dots.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await dots.nth(3).click();
  await expect(dots.nth(3)).toHaveAttribute('aria-pressed', 'true');
  // paused while the pointer is over the panel
  await page.locator('.auth-aside').hover();
  await page.clock.fastForward(12_000);
  await expect(dots.nth(3)).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(5, 5);
  await page.clock.fastForward(5200);
  await expect(dots.nth(4)).toHaveAttribute('aria-pressed', 'true');
});

test('with reduced motion the slideshow does not advance by itself, the dots still work', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSignIn(page);
  const dots = page.locator('.auth-aside').getByRole('button', { name: /^Show photo \d of \d$/ });
  await page.clock.fastForward(16_000);
  await expect(dots.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await dots.nth(2).click();
  await expect(dots.nth(2)).toHaveAttribute('aria-pressed', 'true');
});

test('the logo is the unfiltered original on a transparent background in the app, in light and in dark', async ({
  page,
}) => {
  await signInAsAdmin(page, COLLEGE);
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expectLogo(sidebar, 'the light sidebar');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expectLogo(sidebar, 'the dark sidebar'); // transparent, no filter, no plate
});

test('the platform sign-in page shows the logo', async ({ page }) => {
  await page.goto(`${originOf('admin')}/login`);
  await expectLogo(page.locator('.auth-stage'), 'the platform sign-in page');
});

test('the logo is at the top of the sidebar: wide, collapsed, in the phone menu, and for the platform', async ({
  page,
  browser,
}) => {
  await signInAsAdmin(page, COLLEGE);
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
  await expectLogo(sidebar, 'the sidebar');
  await sidebar.getByRole('button', { name: 'Collapse the sidebar' }).click();
  await expectLogo(sidebar, 'the collapsed sidebar');
  await sidebar.getByRole('button', { name: 'Collapse the sidebar' }).click();

  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expectLogo(page.getByRole('dialog', { name: 'Menu' }), 'the phone menu');

  const platform = await (await browser.newContext()).newPage();
  await signInAsPlatformAdmin(platform);
  await expectLogo(
    platform.getByRole('complementary', { name: 'Sidebar' }),
    'the platform sidebar',
  );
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
