import { readFileSync } from 'node:fs';
import { expect, expectAccessible, HOME_HEADING, originOf, type Page, test } from '../support';

// THE TRAINER'S SCREENS on the demo college, against the real API, storage and worker: mark a written and a spoken answer, read a
// batch's numbers, import a file of questions; and the main failures (a file with a bad row, someone who trains nothing).

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);
const password = () =>
  (JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as { password: string })
    .password;

async function signIn(page: Page, email: string) {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password());
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });
}
const trainer = (page: Page) => signIn(page, `arjun.nair@${SLUG}.example`);

async function checkScreen(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  await expectAccessible(page, label);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, `${label} (dark)`);
  await page.emulateMedia({ colorScheme: 'light' });
  const size = page.viewportSize() as { width: number; height: number };
  await page.setViewportSize({ width: 360, height: 780 });
  await expectAccessible(page, `${label} (360px)`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} scrolls sideways at 360px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

test('a written and a spoken answer are marked from the queue, and the page says who marked them', async ({
  page,
}) => {
  await trainer(page);
  await page.goto(`${ORIGIN}/trainer`);
  await expect(page.getByRole('heading', { name: 'Grading queue' })).toBeVisible();
  await page
    .getByLabel('Batch')
    .selectOption({ label: 'Industry readiness certificate: IRC batch A' });
  await expect(page.getByRole('link', { name: 'Open the attempt of Aditya Menon' })).toBeVisible();
  await checkScreen(page, 'grading queue');
  await page.getByRole('link', { name: 'Open the attempt of Aditya Menon' }).click();
  await expect(page.getByRole('heading', { name: /^Aditya Menon: attempt/ })).toBeVisible();
  await checkScreen(page, 'attempt');

  const answers = page.locator('main section[aria-label^="Question "]');
  await expect(answers).toHaveCount(2);
  await page.getByRole('button', { name: 'Play the spoken answer' }).click();
  const audio = page.getByLabel(/^Spoken answer to question/);
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState)).toBeGreaterThan(0);

  for (let n = 0; n < 2; n++) {
    const answer = answers.nth(n);
    await expect(answer.getByRole('button', { name: 'Save the grade' })).toBeDisabled();
    for (const criterion of await answer.getByRole('group').all())
      await criterion.getByRole('radio').first().check();
    await answer.getByLabel(/^Feedback/).fill('Clear and to the point.');
    await answer.getByRole('button', { name: 'Save the grade' }).click();
    await expect(answer.getByText(/Graded by Prof\. Arjun Nair on/)).toBeVisible();
  }
  await page.getByRole('link', { name: 'Back to the queue' }).click();
  await expect(page.getByRole('link', { name: 'Open the attempt of Aditya Menon' })).toHaveCount(0);
  await page.getByLabel('Status').selectOption('graded');
  await expect(page.getByRole('link', { name: 'Open the attempt of Aditya Menon' })).toBeVisible();
});

test('the numbers of the trainer’s batch say when they were worked out', async ({ page }) => {
  await trainer(page);
  await page.goto(`${ORIGIN}/trainer/batches`);
  await expect(page.getByRole('heading', { name: 'Batch analytics' })).toBeVisible();
  await expect(page.getByText(/learners · As of /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Where learners stop' })).toBeVisible();
  await checkScreen(page, 'batch analytics');
});

test('a file of questions is checked first and added only on confirm', async ({ page }) => {
  await trainer(page);
  await page
    .getByRole('link', { name: /Data Structures/ })
    .first()
    .waitFor();
  const href = await page
    .locator('main')
    .getByRole('link', { name: /Data Structures/ })
    .first()
    .getAttribute('href');
  await page.goto(`${ORIGIN}${href?.match(/^\/offerings\/[0-9a-f-]+/)?.[0]}`);
  await page.getByRole('link', { name: 'Question bank' }).click();
  await page.getByRole('link', { name: 'Import many questions' }).click();
  await expect(page.getByRole('heading', { name: 'Import many questions' })).toBeVisible();
  await expect(page.getByText(/At most 5,000 questions and 5 MB/)).toBeVisible();
  await expect(page.getByText(/Leave the skills column empty/)).toBeVisible();
  await checkScreen(page, 'import');

  // a bad row: nothing can be confirmed
  const upload = async (name: string, text: string) => {
    await page.getByLabel('Question file (.csv or .xlsx)').setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from(text),
    });
    await page.getByRole('button', { name: 'Check the file' }).click();
  };
  await upload(
    'bad.csv',
    'type,question,correct\r\ntrue_false,Water boils at 100 C at sea level.,maybe\r\n',
  );
  await expect(page.getByText(/1 of 1 rows have a problem/)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('rowheader', { name: '1' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0);
  await checkScreen(page, 'import problems');

  // a good file: it survives a reload and is added on confirm
  await page.getByRole('link', { name: 'Upload another file' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV template' }).click();
  const template = readFileSync(await (await download).path(), 'utf8');
  await upload('good.csv', template);
  await expect(page.getByText(/All 8 rows are good/)).toBeVisible({ timeout: 45_000 });
  await page.reload();
  await page.getByRole('button', { name: 'Add 8 questions' }).click();
  await expect(page.getByText(/Done: 8 questions are in the bank/)).toBeVisible({
    timeout: 45_000,
  });
});

test('someone who trains nothing is told so', async ({ page }) => {
  await signIn(page, `ananya.krishnan@${SLUG}.example`);
  await page.goto(`${ORIGIN}/trainer`);
  await expect(page.getByText('Nothing is waiting for you')).toBeVisible();
  await page.goto(`${ORIGIN}/trainer/batches`);
  await expect(page.getByText('You do not train a batch')).toBeVisible();
});
