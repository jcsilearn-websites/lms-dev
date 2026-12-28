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

// AI Skills Lab, part 1, in a real browser with the MOCK model: the home page, the RAG Lab (evaluate, ask with a citation chip), the
// message when the daily AI calls are used up, the Sampling Lab, and the staff page that a learner cannot reach. axe in light, dark
// and at 360 px.

const COLLEGE = 'e2e-one';
const EMAIL = 'ada.ailab@e2e-one.test';

test('a learner evaluates, asks, runs out of AI calls; staff pages stay closed to them', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await createMember(COLLEGE, EMAIL, 'Ada Ailab');
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  try {
    const on = await admin.patch('ailab/settings', {
      data: { enabled: true, dailyCallsPerMember: 1, dailyCallsPerTenant: 100 },
    });
    expect(on.ok()).toBe(true);
    const made = await (
      await admin.post('ailab/manage/corpora', { data: { title: 'E2E Handbook' } })
    ).json();
    for (const [title, body] of [
      [
        'Library hours',
        'The library is open from 8:30 until 8:00 on weekdays. On Saturdays it closes at 1:00 in the afternoon.',
      ],
      [
        'Fines',
        'A book returned late costs Rs. 2 for each day. The fine stops growing at Rs. 200.',
      ],
    ])
      expect(
        (
          await admin.post(`ailab/manage/corpora/${made.id}/documents`, { data: { title, body } })
        ).ok(),
      ).toBe(true);
    for (const [question, expectedSnippet, visible] of [
      ['When does the library shut on Saturday?', 'closes at 1:00 in the afternoon', true],
      ['What is the late fine per day?', 'Rs. 2 for each day', false],
    ] as const)
      expect(
        (
          await admin.post(`ailab/manage/corpora/${made.id}/gold`, {
            data: { question, expectedSnippet, visible },
          })
        ).ok(),
      ).toBe(true);
  } finally {
    await admin.dispose();
  }

  await signIn(page, COLLEGE, EMAIL);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.goto(`${originOf(COLLEGE)}/ailab`);
  await expect(page.getByRole('heading', { name: 'AI Skills Lab', level: 1 })).toBeVisible();
  await expect(page.getByText('Coming soon')).toHaveCount(0);
  await expectAccessible(page, 'AI Skills Lab home (light)');

  await page.getByRole('link', { name: /Open LLM Lab/ }).click();
  await expect(page.getByRole('heading', { name: 'LLM Lab', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Evaluate' }).click();
  await expect(page.getByRole('img', { name: /questions answered/ })).toBeVisible();
  await expect(page.getByText('When does the library shut on Saturday?')).toBeVisible();
  await expect(page.getByText('Hidden question 2')).toBeVisible();
  // the hidden question's words are nowhere on the page
  await expect(page.getByText('late fine per day')).toHaveCount(0);
  await expectAccessible(page, 'LLM Lab with a result (light)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, 'LLM Lab with a result (dark)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'LLM Lab with a result (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });

  // an answer with a citation chip (the mock model cites [1])
  await page
    .getByLabel(/Ask the documents a question/)
    .fill('What time does the library close on Saturday?');
  await page.getByRole('button', { name: 'Ask' }).click();
  const chip = page.getByRole('button', { name: '[1]' });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await chip.click();
  await expect(page.getByRole('blockquote')).toBeVisible();

  // the one daily call is used: the next question gets words, not an error code
  await page.getByLabel(/Ask the documents a question/).fill('What is the fine for a late book?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /used today's AI calls/ })).toBeVisible();
  await expect(page.getByText(/ERR|ailab_budget/)).toHaveCount(0);

  // the Sampling Lab shows the same message with no call left
  await page.getByRole('tab', { name: 'Sampling Lab' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /used today's AI calls/ })).toBeVisible();

  // a learner cannot reach the staff page, and the API refuses too
  await page.goto(`${originOf(COLLEGE)}/ailab/manage`);
  await expect(page.getByText(/do not have permission to manage/)).toBeVisible();
  const learnerApi = await apiAs(COLLEGE, EMAIL);
  try {
    expect((await learnerApi.get('ailab/manage/corpora')).status()).toBe(403);
  } finally {
    await learnerApi.dispose();
  }
});

test('an administrator manages the lab from the staff page', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAsAdmin(page, COLLEGE);
  await page.goto(`${originOf(COLLEGE)}/ailab/manage`);
  await expect(page.getByRole('heading', { name: 'Manage the lab', level: 1 })).toBeVisible();
  await page.getByLabel('New collection').fill('Created in the browser');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Created in the browser')).toBeVisible();
  await page.getByLabel('Document title').fill('Parking');
  await page.getByLabel('Text', { exact: true }).fill('Parking permits cost Rs. 300 a year.');
  await page.getByRole('button', { name: 'Add document' }).click();
  await expect(page.getByText('Parking', { exact: true })).toBeVisible();
  await expectAccessible(page, 'manage the lab (light)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'manage the lab (360 px)');
});
