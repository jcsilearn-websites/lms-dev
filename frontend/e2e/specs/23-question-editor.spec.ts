import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  apiAs,
  type Browser,
  createMember,
  eventually,
  expect,
  expectAccessible,
  HOME_HEADING,
  type Locator,
  originOf,
  type Page,
  signIn,
  test,
} from '../support';

// Every question type, written in the editor and answered by a learner, on the real API, worker and database:
//  - the instructor authors all twelve types (an audio prompt uploaded, a rubric built inside the editor), each with its preview;
//  - a learner answers every one, recording from Chromium's fake microphone, and hands in: the marked-by-machine answers are scored,
//    the three marked by a person wait ("Pending review");
//  - editing a question afterwards leaves the past score alone;
//  - skills with weights appear only for someone who may manage skills; the import page links here; axe in light, dark and 360 px.

const COLLEGE = 'e2e-one';
const COURSE = 'E2Q301';
const INSTRUCTOR = 'edith.author@e2e-one.test';
const LEARNER = 'nils.answers@e2e-one.test';

let courseId = '';
let offeringId = '';
let moduleId = '';
let attemptId = '';

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});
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

/** One second of a quiet tone: 8 kHz, 16 bit, mono. */
function toneWav(): Buffer {
  const rate = 8000;
  const b = Buffer.alloc(44 + rate * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + rate * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(rate * 2, 40);
  for (let i = 0; i < rate; i++)
    b.writeInt16LE(Math.round(4000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return b;
}

const STEM = {
  single_choice: 'Which planet is nearest the Sun?',
  multiple_choice: 'Which of these are prime?',
  true_false: 'Water boils at 100 degrees at sea level.',
  numeric: 'What is g in metres per second squared?',
  short_answer: 'What is the capital of France?',
  essay: 'Why is the sky blue?',
  matching: 'Match each structure with its order.',
  ordering: 'Put the steps of an answer in order.',
  fill_blank: 'Complete the sentence about a stack.',
  listening: 'Listen, then say what you heard.',
  writing: 'Write a note asking for a code review.',
  speaking: 'Introduce yourself in one sentence.',
} as const;
type Kind = keyof typeof STEM;
const PERSON_MARKED: Kind[] = ['essay', 'writing', 'speaking'];

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  const must = async (res: Awaited<ReturnType<typeof admin.post>>) => {
    if (!res.ok() && res.status() !== 409)
      throw new Error(`setup call failed: ${res.status()} ${await res.text()}`);
    return res;
  };
  await must(
    await admin.post('academic-years', {
      data: { label: 'E2E 2026', startDate: '2026-06-01', endDate: '2027-05-31' },
    }),
  );
  const year = (
    (await (await admin.get('academic-years?limit=100')).json()) as {
      items: { id: string; label: string }[];
    }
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
    (await (await admin.get('terms?limit=100')).json()) as { items: { id: string; name: string }[] }
  ).items.find((x) => x.name === 'E2E Semester 1');
  const edith = await createMember(COLLEGE, INSTRUCTOR, 'Edith Author');
  const nils = await createMember(COLLEGE, LEARNER, 'Nils Answers');
  const members = (await (await admin.get(`members?q=admin&limit=10`)).json()) as {
    items: { userId: string; email: string }[];
  };
  const adminId = members.items.find((m) => m.email === `admin@${COLLEGE}.test`)?.userId;
  await must(
    await admin.post('courses', { data: { code: COURSE, title: 'Question types', credits: 1 } }),
  );
  courseId =
    (
      (await (await admin.get(`courses?q=${COURSE}&limit=10`)).json()) as {
        items: { id: string; code: string }[];
      }
    ).items.find((c) => c.code === COURSE)?.id ?? '';
  await must(await admin.post('offerings', { data: { courseId, termId: term?.id } }));
  offeringId = (
    (await (await admin.get(`offerings?courseId=${courseId}&limit=10`)).json()) as {
      items: { id: string }[];
    }
  ).items[0]?.id as string;
  // the administrator also teaches this class: only that person may write questions AND manage skills
  for (const [userId, participation] of [
    [edith, 'instructor'],
    [adminId, 'instructor'],
    [nils, 'learner'],
  ] as const)
    await must(
      await admin.post(`offerings/${offeringId}/participants`, { data: { userId, participation } }),
    );
  await must(await admin.post('skills/defaults'));
  await admin.dispose();
  const teacher = await apiAs(COLLEGE, INSTRUCTOR);
  await must(await teacher.post(`offerings/${offeringId}/publish`));
  moduleId = (
    (await (
      await must(
        await teacher.post(`offerings/${offeringId}/modules`, { data: { title: 'Practice' } }),
      )
    ).json()) as { id: string }
  ).id;
  await must(
    await teacher.patch(`offerings/${offeringId}/modules/${moduleId}`, {
      data: { published: true },
    }),
  );
  await teacher.dispose();
});

async function openEditor(page: Page, type: Kind): Promise<Locator> {
  await page.getByRole('button', { name: 'New question' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New question' });
  await dialog.getByLabel('Type').selectOption(type);
  await dialog.getByRole('textbox', { name: 'Question text' }).click();
  await page.keyboard.type(STEM[type]);
  return dialog;
}
const previewOf = (dialog: Locator) =>
  dialog.getByRole('region', { name: 'Preview: what the learner sees' });
async function add(page: Page, dialog: Locator, type: Kind) {
  await expect(previewOf(dialog)).toContainText(STEM[type]);
  await dialog.getByRole('button', { name: 'Add question' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('listitem').filter({ hasText: STEM[type] })).toBeVisible();
}

test('the instructor writes one question of every type', async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await asUser(browser, INSTRUCTOR);
  await page.goto(url(`/courses/${courseId}/questions`));
  await expect(page.getByRole('heading', { name: 'Question bank' })).toBeVisible();

  let d = await openEditor(page, 'single_choice');
  // someone who does not manage skills is not offered them
  await expect(d.getByText('Skills this question measures')).toHaveCount(0);
  await d.getByLabel('Option 1 text').fill('Mercury');
  await d.getByLabel('Option 2 text').fill('Venus');
  await add(page, d, 'single_choice');

  d = await openEditor(page, 'multiple_choice');
  await d.getByRole('button', { name: 'Add an option' }).click();
  await d.getByLabel('Option 1 text').fill('Two');
  await d.getByLabel('Option 2 text').fill('Three');
  await d.getByLabel('Option 3 text').fill('Four');
  await d.getByLabel('Option 2 is correct').check();
  await add(page, d, 'multiple_choice');

  d = await openEditor(page, 'true_false');
  await add(page, d, 'true_false');

  d = await openEditor(page, 'numeric');
  await d.getByLabel('Correct number').fill('9.8');
  await d.getByLabel(/^Tolerance \(/).fill('0.1');
  await add(page, d, 'numeric');

  d = await openEditor(page, 'short_answer');
  await d.getByLabel(/^Accepted answers, one per line/).fill('Paris');
  await add(page, d, 'short_answer');

  d = await openEditor(page, 'essay');
  await add(page, d, 'essay');

  d = await openEditor(page, 'matching');
  await expect(d.getByText('Fill in both sides of every pair.')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Add question' })).toBeDisabled();
  await d.getByLabel('Pair 1: item').fill('Stack');
  await d.getByLabel('Pair 1: its match').fill('Last in, first out');
  await d.getByLabel('Pair 2: item').fill('Queue');
  await d.getByLabel('Pair 2: its match').fill('First in, first out');
  await accessibleEverywhere(page, 'editor: matching');
  await add(page, d, 'matching');

  d = await openEditor(page, 'ordering');
  await d.getByLabel('Step 1', { exact: true }).fill('Explain why');
  await d.getByLabel('Step 2', { exact: true }).fill('Read the question');
  // keyboard only: put the second step first
  await d.getByRole('button', { name: 'Move step 2 up' }).focus();
  await page.keyboard.press('Enter');
  await expect(d.getByLabel('Step 1', { exact: true })).toHaveValue('Read the question');
  await add(page, d, 'ordering');

  d = await openEditor(page, 'fill_blank');
  await d.getByLabel('Blank 1: words shown with the gap').fill('A stack removes the item added');
  await d.getByLabel('Accepted answers for blank 1, one per line').fill('last\nmost recently');
  await expect(d.getByLabel('Capital letters do not matter')).toBeChecked();
  await add(page, d, 'fill_blank');

  d = await openEditor(page, 'listening');
  await expect(d.getByText(/at most 25 MB and 15 minutes/)).toBeVisible();
  const dir = join(import.meta.dirname, '..', '..', '.e2e-tmp', 'questions');
  mkdirSync(dir, { recursive: true });
  const wav = join(dir, 'announcement.wav');
  writeFileSync(wav, toneWav());
  await d.locator('input[type=file][accept*=".wav"]').setInputFiles(wav);
  await expect(d.getByRole('button', { name: 'Remove the audio' })).toBeVisible();
  await expect(d.locator('audio[aria-label="The audio of this question"]')).toBeVisible();
  // remove, then add again: replacing is the same control
  await d.getByRole('button', { name: 'Remove the audio' }).click();
  await expect(d.getByText('Add the audio the learner listens to.')).toBeVisible();
  await d.locator('input[type=file][accept*=".wav"]').setInputFiles(wav);
  await expect(d.getByRole('button', { name: 'Remove the audio' })).toBeVisible();
  await d.getByLabel('What part 1 asks').fill('What did you hear?');
  await d.getByLabel('Option 1 of part 1 text').fill('A tone');
  await d.getByLabel('Option 2 of part 1 text').fill('A voice');
  await expect(previewOf(d).locator('audio')).toBeVisible();
  await accessibleEverywhere(page, 'editor: listening');
  await add(page, d, 'listening');

  d = await openEditor(page, 'writing');
  await expect(d.getByText(/Choose a rubric, or create one/)).toBeVisible();
  await d.getByRole('button', { name: 'Create a rubric' }).click();
  await d.getByLabel('Name', { exact: true }).fill('Clarity');
  await d.getByLabel('Criterion 1 name').fill('Says what is wanted');
  await d.getByLabel('Description of criterion 1 level 2 (optional)').fill('The request is clear');
  await d.getByRole('button', { name: 'Save the rubric' }).click();
  await expect(d.getByLabel('Rubric (how the answer is marked)')).not.toHaveValue('');
  await expect(previewOf(d)).toContainText('How this is marked');
  await accessibleEverywhere(page, 'editor: writing with a rubric');
  await add(page, d, 'writing');

  d = await openEditor(page, 'speaking');
  await d
    .getByLabel('Rubric (how the answer is marked)')
    .selectOption({ label: 'Clarity (5 points)' });
  await d.getByLabel('Longest recording, in seconds').fill('30');
  await expect(previewOf(d).getByRole('button', { name: 'Record' })).toBeDisabled();
  await add(page, d, 'speaking');

  // a stored question comes back into the form with its parts
  await page
    .getByRole('listitem')
    .filter({ hasText: STEM.matching })
    .getByRole('button', { name: 'Edit' })
    .click();
  const edit = page.getByRole('dialog', { name: /^Edit question/ });
  await expect(
    edit.getByText(/Attempts that already showed the current one keep it/),
  ).toBeVisible();
  await expect(edit.getByLabel('Pair 1: item')).toHaveValue(/Stack|Queue/);
  await edit.getByRole('button', { name: 'Cancel' }).click();

  // the import page says what a file can hold and leads here for the rest
  await page.goto(url(`/trainer/import/${courseId}`));
  await expect(page.getByText('Create these one by one in the question bank:')).toBeVisible();
  await page.getByRole('link', { name: 'New listening question' }).click();
  await expect(page.getByRole('dialog', { name: 'New question' }).getByLabel('Type')).toHaveValue(
    'listening',
  );
  await page.context().close();
});

async function answer(page: Page, type: Kind) {
  switch (type) {
    case 'single_choice':
      return page.getByRole('radio', { name: 'Mercury' }).check();
    case 'multiple_choice':
      await page.getByRole('checkbox', { name: 'Two' }).check();
      return page.getByRole('checkbox', { name: 'Three' }).check();
    case 'true_false':
      return page.getByRole('radio', { name: 'True' }).check();
    case 'numeric':
      return page.getByLabel('Your answer (a number)').fill('9.75');
    case 'short_answer':
      return page.getByRole('textbox', { name: 'Your answer' }).fill('  paris ');
    case 'essay':
    case 'writing':
      return page
        .getByRole('textbox', { name: 'Your answer' })
        .fill('Please review my code this week.');
    case 'matching':
      for (const [item, match] of [
        ['Stack', 'Last in, first out'],
        ['Queue', 'First in, first out'],
      ] as const) {
        const select = page.getByRole('combobox', { name: new RegExp(`: ${item}$`) });
        const value = await select.locator('option', { hasText: match }).getAttribute('value');
        await select.selectOption(value ?? '');
      }
      return;
    case 'ordering': {
      const up = page.getByRole('button', { name: 'Move up: Read the question' });
      if (await up.isEnabled()) return up.click();
      return page.getByRole('button', { name: 'Keep this order as my answer' }).click();
    }
    case 'fill_blank':
      return page.getByLabel('A stack removes the item added').fill('Most Recently');
    case 'listening':
      await expect(page.locator('audio[aria-label="Audio for this question"]')).toBeVisible();
      return page.getByRole('checkbox', { name: 'A tone' }).check();
    case 'speaking':
      await page.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(page.getByRole('timer').filter({ hasText: /0?0:0[2-9] of/ })).toBeVisible();
      await page.getByRole('button', { name: 'Stop recording' }).click();
      return expect(page.getByText(/Your recording is saved/)).toBeVisible({ timeout: 20_000 });
  }
}

test('a learner answers every type: machine-marked answers score, the rest wait for a person', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const teacher = await apiAs(COLLEGE, INSTRUCTOR);
  const bank = (await (await teacher.get(`courses/${courseId}/questions?limit=100`)).json()) as {
    items: { id: string; type: Kind }[];
  };
  expect(bank.items.map((q) => q.type).sort()).toEqual(Object.keys(STEM).sort());
  const item = (await (
    await teacher.post(`offerings/${offeringId}/modules/${moduleId}/items`, {
      data: { kind: 'assessment', title: 'Every type', published: true, required: false },
    })
  ).json()) as { id: string };
  expect(
    (
      await teacher.put(`offerings/${offeringId}/items/${item.id}/assessment`, {
        data: {
          kind: 'practice',
          attemptsAllowed: 1,
          resultsVisibility: 'immediate',
          answersVisibility: 'never',
        },
      })
    ).ok(),
  ).toBe(true);
  expect(
    (
      await teacher.put(`offerings/${offeringId}/items/${item.id}/assessment/slots`, {
        data: {
          slots: bank.items.map((q) => ({ kind: 'fixed', questionId: q.id, points: 2 })),
        },
      })
    ).ok(),
  ).toBe(true);

  const page = await asUser(browser, LEARNER);
  const learner = await apiAs(COLLEGE, LEARNER);
  await eventually(
    async () => (await learner.get(`offerings/${offeringId}/items/${item.id}/page`)).status(),
    (status) => status === 200,
    'the learner to be enrolled',
  );
  await page.goto(url(`/offerings/${offeringId}/items/${item.id}`));
  await page.getByRole('button', { name: 'Start' }).click();
  const nav = page.getByRole('navigation', { name: 'Questions' });
  await expect(nav).toBeVisible();
  attemptId = page.url().split('/attempts/')[1]?.split('/')[0] ?? '';
  const answered: Kind[] = [];
  for (let position = 1; position <= bank.items.length; position++) {
    await nav.getByRole('button', { name: new RegExp(`^Question ${position},`) }).click();
    const section = page.getByRole('region', { name: new RegExp(`^Question ${position} of`) });
    await expect(section).toBeVisible();
    let type: Kind | undefined;
    for (const [kind, stem] of Object.entries(STEM))
      if ((await section.getByText(stem).count()) > 0) type = kind as Kind;
    expect(type, `the type of question ${position}`).toBeDefined();
    await answer(page, type as Kind);
    await expect(
      nav.getByRole('button', { name: new RegExp(`^Question ${position}, answered`) }),
    ).toBeVisible();
    answered.push(type as Kind);
  }
  expect([...answered].sort()).toEqual(Object.keys(STEM).sort());
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page.getByText('Pending review.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Pending review', { exact: true })).toHaveCount(PERSON_MARKED.length);

  const result = (await (
    await learner.get(`offerings/${offeringId}/attempts/${attemptId}/result`)
  ).json()) as {
    questions: { position: number; type: Kind; score: number | null; pendingGrading: boolean }[];
  };
  for (const q of result.questions) {
    if (PERSON_MARKED.includes(q.type)) expect(q.pendingGrading, q.type).toBe(true);
    else expect(q.score, q.type).toBe(2);
  }
  await accessibleEverywhere(page, 'result with pending answers');
  await learner.dispose();
  await teacher.dispose();
  await page.context().close();
});

test('editing a question afterwards leaves the past score alone; skills are for those who manage them', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const scoreOfFirstChoice = async () => {
    const learner = await apiAs(COLLEGE, LEARNER);
    const r = (await (
      await learner.get(`offerings/${offeringId}/attempts/${attemptId}/result`)
    ).json()) as { questions: { type: Kind; score: number | null }[] };
    await learner.dispose();
    return r.questions.find((q) => q.type === 'single_choice')?.score;
  };
  expect(await scoreOfFirstChoice()).toBe(2);

  const page = await asUser(browser, `admin@${COLLEGE}.test`);
  await page.goto(url(`/courses/${courseId}/questions`));
  await page
    .getByRole('listitem')
    .filter({ hasText: STEM.single_choice })
    .getByRole('button', { name: 'Edit' })
    .click();
  const edit = page.getByRole('dialog', { name: /^Edit question/ });
  await edit.getByLabel('Option 2 is correct').check();
  await edit.getByRole('button', { name: 'Add a skill' }).click();
  await edit.getByLabel('Skill 1', { exact: true }).selectOption({ index: 1 });
  await edit.getByLabel('Weight of skill 1 (1 to 100)').fill('3');
  await accessibleEverywhere(page, 'editor: skills');
  await edit.getByRole('button', { name: 'Save as a new version' }).click();
  await expect(page.getByText('Saved as version 2.')).toBeVisible();
  expect(await scoreOfFirstChoice()).toBe(2);

  await page
    .getByRole('listitem')
    .filter({ hasText: STEM.single_choice })
    .getByRole('button', { name: 'Edit' })
    .click();
  await expect(
    page.getByRole('dialog', { name: /^Edit question/ }).getByLabel('Weight of skill 1 (1 to 100)'),
  ).toHaveValue('3');
  await page.context().close();
});
