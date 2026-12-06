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
    test(`sign-in page at ${width} px, ${scheme}: logo, picture, a usable form, accessible`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 360 ? 780 : 800 });
      await page.emulateMedia({ colorScheme: scheme });
      await openSignIn(page);
      await expectLogo(page.getByRole('banner'), 'the sign-in page');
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
  const logo = page.getByRole('banner').getByRole('img', { name: 'JCS iLearn', exact: true });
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

test('the background video: wide screens only, never with reduced motion, a poster on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${originOf(COLLEGE)}/login`);
  const video = page.locator('.login-video video');
  await expect(video).toHaveCount(1);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('loop', true);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('.auth-stage')).toBeVisible();
  await expect(page.locator('.login-video video')).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.reload();
  await expect(page.locator('.auth-stage')).toBeVisible();
  await expect(page.locator('.login-video video')).toHaveCount(0);
});

test('the platform sign-in page shows the logo', async ({ page }) => {
  await page.goto(`${originOf('admin')}/login`);
  await expectLogo(page.getByRole('banner'), 'the platform sign-in page');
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
