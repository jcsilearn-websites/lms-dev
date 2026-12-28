import { randomUUID } from 'node:crypto';
import {
  apiAs,
  type Browser,
  createMember,
  expect,
  expectAccessible,
  HOME_HEADING,
  originOf,
  type Page,
  signIn,
  test,
} from '../support';

// On the real API and database:
//  - an instructor opens a locked item for ONE learner, with a reason and an end; the learner sees that it was opened for them;
//  - an administrator edits a program's levels and stage order, is told why it cannot be deleted while a learner is enrolled,
//    and deletes it afterwards; axe in light, dark and 360 px.

const COLLEGE = 'e2e-one';
const COURSE = 'E2P401';
const INSTRUCTOR = 'olive.override@e2e-one.test';
const LEARNER = 'pavan.locked@e2e-one.test';

let offeringId = '';
let lockedId = '';
let programId = '';
let batchId = '';
let learnerMembershipId = '';

test.describe.configure({ mode: 'serial' });

const url = (path: string) => `${originOf(COLLEGE)}${path}`;
async function asUser(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, COLLEGE, email);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  return page;
}
async function accessibleEverywhere(page: Page, label: string) {
  await expectAccessible(page, `${label} (light)`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, `${label} (dark)`);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, `${label} (360 px)`);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    `${label}: no sideways scrolling at 360 px`,
  ).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1280, height: 720 });
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  const must = async (res: Awaited<ReturnType<typeof admin.post>>) => {
    if (!res.ok() && res.status() !== 409)
      throw new Error(`setup call failed: ${res.status()} ${await res.text()}`);
    return res;
  };
  const json = async <T>(res: Awaited<ReturnType<typeof admin.post>>) =>
    (await (await must(res)).json()) as T;
  await must(
    await admin.post('academic-years', {
      data: { label: 'E2E 2026', startDate: '2026-06-01', endDate: '2027-05-31' },
    }),
  );
  const year = (
    await json<{ items: { id: string; label: string }[] }>(
      await admin.get('academic-years?limit=100'),
    )
  ).items.find((y) => y.label === 'E2E 2026');
  await must(
    await admin.post('terms', {
      data: {
        academicYearId: year?.id,
        name: 'E2E Semester 1',
        startDate: '2026-06-01',
        endDate: '2026-11-30',
      },
    }),
  );
  const term = (
    await json<{ items: { id: string; name: string }[] }>(await admin.get('terms?limit=100'))
  ).items.find((x) => x.name === 'E2E Semester 1');
  const olive = await createMember(COLLEGE, INSTRUCTOR, 'Olive Override');
  const pavan = await createMember(COLLEGE, LEARNER, 'Pavan Locked');
  await must(
    await admin.post('courses', { data: { code: COURSE, title: 'Locked content', credits: 1 } }),
  );
  const courseId = (
    await json<{ items: { id: string; code: string }[] }>(
      await admin.get(`courses?q=${COURSE}&limit=10`),
    )
  ).items.find((c) => c.code === COURSE)?.id;
  await must(await admin.post('offerings', { data: { courseId, termId: term?.id } }));
  offeringId = (
    await json<{ items: { id: string }[] }>(
      await admin.get(`offerings?courseId=${courseId}&limit=10`),
    )
  ).items[0]?.id as string;
  for (const [userId, participation] of [
    [olive, 'instructor'],
    [pavan, 'learner'],
  ] as const)
    await must(
      await admin.post(`offerings/${offeringId}/participants`, { data: { userId, participation } }),
    );
  learnerMembershipId = (
    await json<{ items: { id: string; userId: string }[] }>(
      await admin.get(`members?q=pavan&limit=10`),
    )
  ).items.find((m) => m.userId === pavan)?.id as string;

  const teacher = await apiAs(COLLEGE, INSTRUCTOR);
  await must(await teacher.post(`offerings/${offeringId}/publish`));
  const moduleId = (
    await json<{ id: string }>(
      await teacher.post(`offerings/${offeringId}/modules`, { data: { title: 'Unit 1' } }),
    )
  ).id;
  await must(
    await teacher.patch(`offerings/${offeringId}/modules/${moduleId}`, {
      data: { published: true },
    }),
  );
  const addItem = async (title: string) =>
    (
      await json<{ id: string }>(
        await teacher.post(`offerings/${offeringId}/modules/${moduleId}/items`, {
          data: {
            kind: 'text',
            title,
            published: true,
            body: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: title }] }],
            },
          },
        }),
      )
    ).id;
  const first = await addItem('Read this first');
  lockedId = await addItem('The second lesson');
  await must(
    await teacher.post(`offerings/${offeringId}/unlock-rules`, {
      data: {
        targetKind: 'item',
        targetId: lockedId,
        ruleKind: 'after_complete',
        refItemId: first,
      },
    }),
  );
  await teacher.dispose();

  programId = (
    await json<{ id: string }>(
      await admin.post('training-programs', {
        data: { requestKey: randomUUID(), code: 'E2E-EDIT', title: 'Editable program' },
      }),
    )
  ).id;
  for (const title of ['Foundation', 'Practice'])
    await must(await admin.post(`training-programs/${programId}/stages`, { data: { title } }));
  batchId = (
    await json<{ id: string }>(
      await admin.post(`training-programs/${programId}/batches`, {
        data: { requestKey: randomUUID(), name: 'Edit batch', startDate: '2026-07-01' },
      }),
    )
  ).id;
  await must(
    await admin.post(`training-batches/${batchId}/learners`, {
      data: { membershipIds: [learnerMembershipId] },
    }),
  );
  await admin.dispose();
});

test('an instructor opens a locked lesson for one learner, who is told so', async ({ browser }) => {
  const learner = await asUser(browser, LEARNER);
  await learner.goto(url(`/offerings/${offeringId}`));
  await expect(learner.getByText('The second lesson')).toBeVisible();
  await expect(learner.getByRole('link', { name: /The second lesson/ })).toHaveCount(0);

  const teacher = await asUser(browser, INSTRUCTOR);
  await teacher.goto(url(`/offerings/${offeringId}`));
  await teacher.getByRole('link', { name: 'Unlock for a learner' }).click();
  await expect(teacher.getByRole('heading', { name: 'Unlock for a learner' })).toBeVisible();
  const learnerBox = teacher.getByLabel('Learner');
  const option = learnerBox.locator('option', { hasText: 'Pavan Locked' });
  await expect(option).toHaveCount(1);
  await learnerBox.selectOption((await option.getAttribute('value')) as string);
  await teacher.getByLabel('What to open').selectOption(lockedId);
  await teacher.getByLabel('Reason').fill('Joined two weeks late');
  await teacher.getByLabel('Ends (optional)').fill('2035-01-01T09:00');
  await teacher.getByRole('button', { name: 'Open for this learner' }).click();
  await expect(teacher.getByText('in force')).toBeVisible();
  await accessibleEverywhere(teacher, 'unlock overrides');

  await learner.reload();
  await expect(learner.getByRole('link', { name: /The second lesson/ })).toBeVisible();
  await expect(learner.getByText('Opened for you')).toBeVisible();
  await expect(learner.getByText('Joined two weeks late')).toHaveCount(0);

  await teacher.getByRole('button', { name: /^Revoke the override of Pavan Locked/ }).click();
  await teacher.getByRole('button', { name: 'Revoke override' }).click();
  await expect(teacher.getByText('revoked', { exact: true })).toBeVisible();
  await learner.reload();
  await expect(learner.getByText('The second lesson')).toBeVisible();
  await expect(learner.getByRole('link', { name: /The second lesson/ })).toHaveCount(0);
});

test('an administrator edits a program and deletes it once nobody is enrolled', async ({
  browser,
}) => {
  const page = await asUser(browser, `admin@${COLLEGE}.test`);
  await page.goto(url(`/training/programs/${programId}`));
  await expect(page.getByRole('heading', { name: 'Editable program' })).toBeVisible();

  await page.getByRole('button', { name: 'Move up: stage Practice' }).click();
  await expect(page.getByLabel('Stage 1 title')).toHaveValue('Practice');

  await page.getByRole('button', { name: 'Add level' }).click();
  const names = page.getByLabel(/^Level \d+ name$/);
  const count = await names.count();
  await names.last().fill('Distinction');
  await page.getByLabel(`Level ${count} from (%)`).fill('99');
  await page.getByRole('button', { name: 'Save levels' }).click();
  await expect(page.getByText('Levels saved.')).toBeVisible();
  await accessibleEverywhere(page, 'program editing');

  await page.getByRole('button', { name: 'Delete program' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete "Editable program"?' });
  await dialog.getByRole('button', { name: 'Delete program' }).click();
  await expect(
    page.locator('p[role="alert"]', { hasText: 'cannot be deleted while learners are enrolled' }),
  ).toBeVisible();

  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  expect(
    (await admin.delete(`training-batches/${batchId}/learners/${learnerMembershipId}`)).ok(),
  ).toBe(true);
  await admin.dispose();
  // the error toast stays until closed and can sit over the button
  await page.reload();
  await page.getByRole('button', { name: 'Delete program' }).click();
  await dialog.getByRole('button', { name: 'Delete program' }).click();
  await expect(page.getByText('Program deleted.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editable program' })).toHaveCount(0);
});
