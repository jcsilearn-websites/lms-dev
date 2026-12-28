import { goodProject, notAProject } from '../pbi-fixture';
import {
  apiAs,
  createMember,
  expect,
  expectAccessible,
  HOME_HEADING,
  originOf,
  signIn,
  signInAsAdmin,
  test,
} from '../support';

// AI Skills Lab part 3, in a real browser with the real API: the per-learner data challenge (partial and full submit, the attempt cap, a double
// click making ONE attempt, a file download) and the project check (a good fixture project, a corrupt zip), plus the staff page that a learner cannot
// reach. The expected values are looked up through the audited staff route and typed in like a learner would.

const COLLEGE = 'e2e-one';
const EMAIL = 'dana.data@e2e-one.test';

test('a learner downloads their data, answers, hits the cap and gets a project checked', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await createMember(COLLEGE, EMAIL, 'Dana Data');
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  let challengeId = '';
  let expected: Record<string, string> = {};
  try {
    expect((await admin.patch('ailab/settings', { data: { enabled: true } })).ok()).toBe(true);
    // set up the retail challenge (once), publish it with a cap of 3 attempts
    const listed = await (await admin.get('ailab/manage/data/challenges')).json();
    challengeId = listed.items[0]?.id;
    if (!challengeId) {
      const made = await admin.post('ailab/manage/data/challenges', {
        data: { key: 'retail-sales' },
      });
      expect(made.ok(), await made.text()).toBe(true);
      challengeId = (await made.json()).id;
    }
    expect(
      (
        await admin.patch(`ailab/manage/data/challenges/${challengeId}`, {
          data: { status: 'published', attemptsCap: 3 },
        })
      ).ok(),
    ).toBe(true);
    const members = await (await admin.get(`members?q=dana`)).json();
    const membershipId = members.items.find((m: { email: string }) => m.email === EMAIL).id;
    const key = await (
      await admin.get(
        `ailab/manage/data/challenges/${challengeId}/members/${membershipId}/answer-key`,
      )
    ).json();
    expected = Object.fromEntries(
      key.questions.map((q: { id: string; expected: string }) => [q.id, q.expected]),
    );
  } finally {
    await admin.dispose();
  }

  await signIn(page, COLLEGE, EMAIL);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.goto(`${originOf(COLLEGE)}/ailab`);
  await page.getByRole('link', { name: /Open Power BI & Data Analytics/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Power BI & Data Analytics', level: 1 }),
  ).toBeVisible();
  await expectAccessible(page, 'Data home (light)');
  await page.getByRole('link', { name: /Open Retail Sales Analysis/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Retail Sales Analysis', level: 1 }),
  ).toBeVisible();

  // the files: the all-in-one ZIP and one CSV are real downloads
  const zipDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download all three files/ }).click();
  expect((await zipDownload).suggestedFilename()).toMatch(/\.zip$/);
  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'orders.csv' }).click();
  expect((await csvDownload).suggestedFilename()).toBe('orders.csv');
  await expectAccessible(page, 'Data challenge (light)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, 'Data challenge (dark)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Data challenge (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });

  // a partial submit: two right answers, a double click is ONE attempt
  const boxes = page.getByRole('textbox');
  await boxes.nth(0).fill(expected.net_revenue ?? '');
  await boxes.nth(1).fill(expected.top_region ?? '');
  await page.getByRole('button', { name: 'Submit answers' }).dblclick();
  await expect(page.getByText(/Score [0-9]+ out of 100: 2 of 6 correct/)).toBeVisible();
  await expect(page.getByText('2 of 3 attempts left')).toBeVisible();
  // the expected values appear nowhere on a learner's page
  expect(await page.locator('main').textContent()).not.toContain(expected.net_revenue ?? 'x');

  // a full submit shows the reference DAX
  for (const [n, q] of [
    'net_revenue',
    'top_region',
    'month_revenue',
    'category_aov',
    'repeat_customers',
    'mom_growth',
  ].entries())
    await boxes.nth(n).fill(expected[q] ?? '');
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByText(/Score 100 out of 100: 6 of 6 correct/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reference DAX' })).toBeVisible();

  // the cap: one attempt left, use it, then the button is disabled and the words say so
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByText('No attempts left')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit answers' })).toBeDisabled();
  await page.getByRole('tab', { name: 'My attempts' }).click();
  await expect(page.getByText(/^Attempt 3: score/)).toBeVisible();
  await page.getByRole('tab', { name: 'Leaderboard' }).click();
  await expect(page.getByRole('row').filter({ hasText: '(you)' })).toBeVisible();
  await expectAccessible(page, 'Data leaderboard (light)');

  // the project check: a good fixture project, then a zip that is no project
  await page.goto(`${originOf(COLLEGE)}/ailab/data`);
  await page.getByRole('tab', { name: 'Project check' }).click();
  await expect(page.getByText(/Zip the WHOLE project folder/)).toBeVisible();
  await expectAccessible(page, 'Project check (light)');
  await page.getByLabel('Project .zip file').setInputFiles({
    name: 'Sales.zip',
    mimeType: 'application/zip',
    buffer: goodProject(),
  });
  await expect(page.getByText('Score 100 out of 100').first()).toBeVisible();
  await expectAccessible(page, 'Project check report (light)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Project check report (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByLabel('Project .zip file').setInputFiles({
    name: 'other.zip',
    mimeType: 'application/zip',
    buffer: notAProject(),
  });
  await expect(page.getByText('We could not read this project')).toBeVisible();

  // the staff page is closed to a learner, in the browser and at the API
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/data`);
  await expect(page.getByText('This page is for administrators')).toBeVisible();
  const learnerApi = await apiAs(COLLEGE, EMAIL);
  try {
    expect((await learnerApi.get('ailab/manage/data/challenges')).status()).toBe(403);
  } finally {
    await learnerApi.dispose();
  }
});

test('an administrator manages the data challenge and looks up an answer key (audited)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsAdmin(page, COLLEGE);
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/data`);
  await expect(
    page.getByRole('heading', { name: 'Manage data challenges', level: 1 }),
  ).toBeVisible();
  await page.getByLabel('Attempts for each learner').fill('4');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(/written to the audit log with your name/)).toBeVisible();
  await page.getByLabel('Find a learner by name or e-mail').fill('dana');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: 'Show expected answers' }).first().click();
  await expect(page.getByRole('table', { name: /Expected answers of/ })).toBeVisible();
  await expectAccessible(page, 'Data staff page (light)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Data staff page (360 px)');
});
