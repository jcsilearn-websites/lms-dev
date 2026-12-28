import { createMember, expect, HOME_HEADING, originOf, signIn, test } from '../support';

// Step 19: (1) two tabs of one browser share ONE session cookie; when another person signs in in one tab, the other
// tab must notice and show the new person, never the old one's cached screens. (2) Printing shows no application chrome.

const COLLEGE = 'e2e-one';
const OTHER = `identity.member@${COLLEGE}.test`;

test('a second tab follows a change of person made in the first tab', async ({ context }) => {
  await createMember(COLLEGE, OTHER, 'Identity Member');
  const a = await context.newPage();
  await signIn(a, COLLEGE, `admin@${COLLEGE}.test`);
  await expect(a.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  const b = await context.newPage();
  await b.goto(`${originOf(COLLEGE)}/`);
  await expect(b.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await expect(b.getByRole('link', { name: 'Audit log' })).toBeVisible();

  // another person signs in on this browser: the cookie is replaced (clearing it fires no event in the other tab)
  await context.clearCookies();
  await signIn(a, COLLEGE, OTHER);
  await expect(a.getByRole('heading', { name: HOME_HEADING })).toBeVisible();

  await b.bringToFront();
  // the tab was in the background: focusing it is what a person does; the page then reloads itself as the new person
  // (the check is throttled to one per 2 s, so the focus is repeated until the page has reloaded as the new person)
  await expect
    .poll(
      async () => {
        await b.evaluate(() => window.dispatchEvent(new Event('focus'))).catch(() => undefined);
        return b.getByText(/You are now signed in as/).isVisible();
      },
      { timeout: 20_000, intervals: [1000, 2500] },
    )
    .toBe(true);
  await expect(b.getByText(/You are now signed in as/)).toBeVisible();
  await expect(b.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
});

test('printing hides the application chrome', async ({ page }) => {
  await signIn(page, COLLEGE, `admin@${COLLEGE}.test`);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(page.getByRole('main')).toBeVisible();
});
