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

// AI Skills Lab part 4b in a real browser with the real API: the progress cards on the /ailab home (a learner finishes the data challenge through the
// API and the card says Proven) and the staff summary (no name anywhere, a head count below five, a learner kept out).

const COLLEGE = 'e2e-one';
const EMAIL = 'pia.progress@e2e-one.test';

test('a learner sees their lab level on the home page and the HOD sees the college summary', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await createMember(COLLEGE, EMAIL, 'Pia Progress');
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  let challengeId = '';
  let expected: Record<string, string> = {};
  try {
    expect((await admin.patch('ailab/settings', { data: { enabled: true } })).ok()).toBe(true);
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
          data: { status: 'published', attemptsCap: 5 },
        })
      ).ok(),
    ).toBe(true);
    const members = await (await admin.get('members?q=pia')).json();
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
  const learner = await apiAs(COLLEGE, EMAIL);
  try {
    const sent = await learner.post(`ailab/data/challenges/${challengeId}/attempts`, {
      data: { answers: expected, requestKey: 'pia-progress-attempt-1' },
    });
    expect(sent.ok(), await sent.text()).toBe(true);
  } finally {
    await learner.dispose();
  }

  await signIn(page, COLLEGE, EMAIL);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.goto(`${originOf(COLLEGE)}/ailab`);
  await expect(page.getByRole('heading', { name: 'AI Skills Lab', level: 1 })).toBeVisible();
  // the data domain is at 100 on its one challenge: Proven; the others are not started
  const dataCard = page.getByRole('listitem').filter({ hasText: 'Power BI & Data Analytics' });
  await expect(dataCard.getByText('Lab level: Proven')).toBeVisible();
  await expect(dataCard.getByRole('img', { name: /score 100 out of 100/ })).toBeVisible();
  await expect(page.getByText(/Lab level: Not started/).first()).toBeVisible();
  await expectAccessible(page, 'Lab home with progress (light)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, 'Lab home with progress (dark)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Lab home with progress (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });

  // a learner cannot read the staff summary, in the browser or at the API
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/summary`);
  await expect(page.getByText('This page is for administrators')).toBeVisible();
  const again = await apiAs(COLLEGE, EMAIL);
  try {
    expect((await again.get('ailab/manage/summary')).status()).toBe(403);
  } finally {
    await again.dispose();
  }
});

test('the staff summary names nobody and shows a head count where fewer than five tried', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsAdmin(page, COLLEGE);
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/summary`);
  await expect(page.getByRole('heading', { name: 'Lab summary', level: 1 })).toBeVisible();
  await expect(page.getByText(/it cannot yet be narrowed to one batch/)).toBeVisible();
  const main = page.locator('main');
  await expect(
    main.getByText(/have tried this so far|has tried this so far/).first(),
  ).toBeVisible();
  expect(await main.textContent()).not.toContain('Pia Progress');
  expect(await main.textContent()).not.toContain('pia.progress');
  await expectAccessible(page, 'Lab summary (light)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, 'Lab summary (dark)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Lab summary (360 px)');
});
