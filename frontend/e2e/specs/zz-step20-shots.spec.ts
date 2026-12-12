import { mkdirSync } from 'node:fs';
import { originOf, signInAsAdmin, test } from '../support';

// Step 20 screenshots (looked at by hand): sign-in, and the sidebar in light and dark. Written to docs/ui-review/step20/.
const OUT = '../docs/ui-review/step20';
mkdirSync(OUT, { recursive: true });

test('step 20 screenshots', async ({ page }) => {
  for (const [w, h] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${originOf('e2e-one')}/login`);
    await page.getByLabel('Email').waitFor();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/login-${w}-slide1.png` });
    const dots = page.locator('.auth-aside').getByRole('button', { name: /^Show photo/ });
    if (await dots.count()) {
      await dots.nth(2).click();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${OUT}/login-${w}-slide3.png` });
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await signInAsAdmin(page, 'e2e-one');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/admin-home-light.png` });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/admin-home-dark.png` });
  const logo = page.getByRole('complementary', { name: 'Sidebar' }).locator('.logo-wrap');
  await logo.screenshot({ path: `${OUT}/sidebar-logo-dark.png` });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await logo.screenshot({ path: `${OUT}/sidebar-logo-light.png` });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${OUT}/admin-home-dark-390.png` });
});
