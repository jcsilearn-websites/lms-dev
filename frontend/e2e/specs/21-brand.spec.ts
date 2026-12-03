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
// collapsed, and in the phone's menu), the favicon; and the sign-in page itself, with its book, at 1280 px and 360 px, light and dark.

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
    test(`sign-in page at ${width} px, ${scheme}: logo, book, a usable form, accessible`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 360 ? 780 : 800 });
      await page.emulateMedia({ colorScheme: scheme });
      await openSignIn(page);
      await expectLogo(page.getByRole('banner'), 'the sign-in page');
      await expect(page.getByTestId('book-scene')).toBeVisible();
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

test('the book turns its pages, and stands still for someone who asked for less motion', async ({
  page,
}) => {
  const moving = () =>
    page.getByTestId('book-scene').evaluate((el) => el.getAnimations({ subtree: true }).length);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${originOf(COLLEGE)}/login`);
  await expect(page.getByTestId('book-scene')).toBeVisible();
  await expect.poll(moving).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(moving).toBe(0);
});

for (const [width, height] of [
  [1024, 700],
  [1280, 800],
  [360, 780],
] as const) {
  test(`a turning page never passes over the logo, the words or the form at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openSignIn(page);
    const scene = page.getByTestId('book-scene');
    await expect(scene).toBeVisible();
    // every tenth of a second of three loops, the faces that can be seen against what is written around the book
    const room = await scene.evaluate((el) => {
      const animations = el.getAnimations({ subtree: true });
      const written = [...document.querySelectorAll('header img, header p')].filter(
        (e) => e.getClientRects().length > 0,
      );
      const textBottom = Math.max(...written.map((e) => e.getBoundingClientRect().bottom));
      const formTop = document.querySelector('main .auth-panel')?.getBoundingClientRect();
      let top = Number.POSITIVE_INFINITY;
      let bottom = Number.NEGATIVE_INFINITY;
      let seen = 0;
      for (let time = 0; time < 30_000; time += 100) {
        for (const a of animations) {
          a.pause();
          a.currentTime = time;
        }
        for (const face of el.querySelectorAll('.book-turn .book-page')) {
          if (getComputedStyle(face).opacity === '0' || face.getClientRects().length === 0)
            continue;
          const box = face.getBoundingClientRect();
          seen += 1;
          top = Math.min(top, box.top);
          bottom = Math.max(bottom, box.bottom);
        }
      }
      // stacked on a phone: the form starts under the book; side by side on a wide screen
      const stacked = window.innerWidth < 1024;
      return {
        seen,
        aboveText: top - textBottom,
        aboveForm: stacked && formTop ? formTop.top - bottom : 0,
      };
    });
    expect(room.seen).toBeGreaterThan(0);
    expect(room.aboveText).toBeGreaterThanOrEqual(0);
    expect(room.aboveForm).toBeGreaterThanOrEqual(0);
  });
}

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
