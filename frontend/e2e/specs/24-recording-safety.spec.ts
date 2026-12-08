import {
  apiAs,
  createMember,
  eventually,
  expect,
  originOf,
  type Page,
  signIn,
  test,
} from '../support';

// Recording safety in a REAL browser (Chromium, Firefox and WebKit: playwright.config.ts), on the real API, worker and database:
//  - the browser records from a fake microphone and the server accepts the container it produces;
//  - an upload that cannot finish is kept in the browser's own storage and goes again after a reload;
//  - handing in while it is on its way waits for it, and says so;
//  - the copy on the device is gone once it is saved, and at sign-out;
//  - a listening prompt with a limit is counted by the server.
// The people and the course are named after the browser: the three runs share one database.

const COLLEGE = 'e2e-one';
const STEM = { speaking: 'Say one sentence about your day.', listening: 'Listen to the notice.' };

let offeringId = '';
let itemId = '';
let learnerEmail = '';

test.describe.configure({ mode: 'serial' });
// the service worker has its own spec (19); here it would hide the requests this one holds back
test.use({ serviceWorkers: 'block' });

const url = (path: string) => `${originOf(COLLEGE)}${path}`;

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

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

test.beforeAll(async ({ browserName }) => {
  test.setTimeout(120_000);
  const code = `E2R${browserName.slice(0, 3).toUpperCase()}`;
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  const must = async (res: Awaited<ReturnType<typeof admin.post>>) => {
    if (!res.ok() && res.status() !== 409)
      throw new Error(`setup call failed: ${res.status()} ${await res.text()}`);
    return res;
  };
  const json = async <T>(res: Awaited<ReturnType<typeof admin.post>>) =>
    (await (await must(res)).json()) as T;
  const named = async (path: string, key: string, value: string) =>
    (await json<{ items: Record<string, string>[] }>(await admin.get(path))).items.find(
      (x) => x[key] === value,
    )?.id as string;

  await must(
    await admin.post('academic-years', {
      data: { label: 'E2R 2026', startDate: '2027-06-01', endDate: '2028-05-31' },
    }),
  );
  const yearId = await named('academic-years?limit=100', 'label', 'E2R 2026');
  await must(
    await admin.post('terms', {
      data: {
        academicYearId: yearId,
        name: 'E2R Semester',
        startDate: '2027-06-01',
        endDate: '2027-11-30',
      },
    }),
  );
  const termId = await named('terms?limit=100', 'name', 'E2R Semester');
  const instructorEmail = `ines.${browserName}@e2e-one.test`;
  learnerEmail = `rohan.${browserName}@e2e-one.test`;
  const instructor = await createMember(COLLEGE, instructorEmail, `Ines ${browserName}`);
  const learner = await createMember(COLLEGE, learnerEmail, `Rohan ${browserName}`);
  await must(
    await admin.post('courses', { data: { code, title: `Recording ${browserName}`, credits: 1 } }),
  );
  const courseId = await named(`courses?q=${code}&limit=10`, 'code', code);
  await must(await admin.post('offerings', { data: { courseId, termId } }));
  offeringId = (
    await json<{ items: { id: string }[] }>(
      await admin.get(`offerings?courseId=${courseId}&limit=10`),
    )
  ).items[0]?.id as string;
  for (const [userId, participation] of [
    [instructor, 'instructor'],
    [learner, 'learner'],
  ] as const)
    await must(
      await admin.post(`offerings/${offeringId}/participants`, { data: { userId, participation } }),
    );
  await admin.dispose();

  const teacher = await apiAs(COLLEGE, instructorEmail);
  await must(await teacher.post(`offerings/${offeringId}/publish`));
  const moduleId = (
    await json<{ id: string }>(
      await teacher.post(`offerings/${offeringId}/modules`, { data: { title: 'Speaking' } }),
    )
  ).id;
  await must(
    await teacher.patch(`offerings/${offeringId}/modules/${moduleId}`, {
      data: { published: true },
    }),
  );
  const wav = toneWav();
  const upload = await json<{
    file: { id: string };
    upload: { url: string; headers: Record<string, string> };
  }>(
    await teacher.post(`courses/${courseId}/files`, { data: { name: 'n.wav', size: wav.length } }),
  );
  await must(
    await teacher.put(upload.upload.url.replace(/^.*?\/api\//, ''), {
      data: wav,
      headers: upload.upload.headers,
    }),
  );
  await must(await teacher.post(`files/${upload.file.id}/confirm`));
  const question = async (data: Record<string, unknown>) =>
    (await json<{ id: string }>(await teacher.post(`courses/${courseId}/questions`, { data }))).id;
  const speaking = await question({ type: 'speaking', stem: doc(STEM.speaking), maxSeconds: 30 });
  const listening = await question({
    type: 'listening',
    stem: doc(STEM.listening),
    audio: { fileId: upload.file.id },
    maxPlays: 2,
    transcript: 'The library closes at five.',
    showTranscript: true,
    items: [{ kind: 'text', prompt: doc('When does it close?'), accepted: ['five'] }],
  });
  itemId = (
    await json<{ id: string }>(
      await teacher.post(`offerings/${offeringId}/modules/${moduleId}/items`, {
        data: { kind: 'assessment', title: 'Spoken check', published: true, required: false },
      }),
    )
  ).id;
  const base = `offerings/${offeringId}/items/${itemId}/assessment`;
  await must(await teacher.put(base, { data: { kind: 'practice', attemptsAllowed: 2 } }));
  await must(
    await teacher.put(`${base}/slots`, {
      data: {
        slots: [speaking, listening].map((questionId) => ({
          kind: 'fixed',
          questionId,
          points: 2,
        })),
      },
    }),
  );
  await teacher.dispose();
});

/** The recordings this browser keeps: how many, or 0 when there is no database at all. */
const keptTakes = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('lms-takes');
        // opening a database that is not there creates it empty, without the store: abort so that nothing is created
        open.onupgradeneeded = () => open.transaction?.abort();
        open.onerror = () => resolve(0);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('takes')) {
            db.close();
            return resolve(0);
          }
          const count = db.transaction('takes').objectStore('takes').count();
          count.onsuccess = () => {
            db.close();
            resolve(count.result);
          };
        };
      }),
  );

async function openAttempt(page: Page): Promise<void> {
  await signIn(page, COLLEGE, learnerEmail);
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible();
  const learner = await apiAs(COLLEGE, learnerEmail);
  await eventually(
    async () => (await learner.get(`offerings/${offeringId}/items/${itemId}/page`)).status(),
    (status) => status === 200,
    'the learner to be enrolled',
  );
  await learner.dispose();
  await page.goto(url(`/offerings/${offeringId}/items/${itemId}`));
  const open = /^(Start|Continue)/;
  await page
    .getByRole('button', { name: open })
    .or(page.getByRole('link', { name: open }))
    .click();
  await expect(page.getByRole('navigation', { name: 'Questions' })).toBeVisible();
}

async function show(page: Page, stem: string) {
  const nav = page.getByRole('navigation', { name: 'Questions' });
  for (const position of [1, 2]) {
    await nav.getByRole('button', { name: new RegExp(`^Question ${position},`) }).click();
    if ((await page.getByText(stem).count()) > 0) return;
  }
  throw new Error(`no question "${stem}"`);
}

async function record(page: Page) {
  await show(page, STEM.speaking);
  await page.getByRole('button', { name: /^Record( again)?$/ }).click();
  await expect(page.getByRole('timer').filter({ hasText: /0?0:0[2-9] of/ })).toBeVisible();
  await page.getByRole('button', { name: 'Stop recording' }).click();
}

const CONFIRM = '**/recordings/*/confirm';

/**
 * The container this browser records in, or null when it cannot record at all. Only WebKit may answer null (Playwright's Windows
 * build has no MediaRecorder): there the page must say so, and the steps that need a recording cannot run.
 */
async function recordsIn(page: Page, browserName: string): Promise<string | null> {
  const type = await page.evaluate(() =>
    typeof MediaRecorder === 'function' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? ([
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4;codecs=mp4a.40.2',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ].find((t) => MediaRecorder.isTypeSupported(t)) ?? null)
      : null,
  );
  process.stdout.write(`${browserName} records in: ${type ?? 'nothing (no MediaRecorder)'}
`);
  if (type === null) expect(browserName, 'only WebKit may be unable to record').toBe('webkit');
  return type;
}

test('an unsent recording survives a reload, handing in waits for it, and the copy is deleted', async ({
  page,
  browserName,
}) => {
  test.setTimeout(150_000);
  await openAttempt(page);
  if ((await recordsIn(page, browserName)) === null) {
    await show(page, STEM.speaking);
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByText(/This browser cannot record sound/)).toBeVisible();
    test.info().annotations.push({ type: 'not-tested', description: 'this build cannot record' });
    return;
  }
  // the connection fails at the last step of the upload
  await page.route(CONFIRM, (route) => route.abort());
  await record(page);
  await expect(page.getByText(/The connection failed|This recording is not saved/)).toBeVisible();
  await expect.poll(() => keptTakes(page)).toBe(1);

  // a reload: the browser still has the recording and sends it again
  await page.unroute(CONFIRM);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Questions' })).toBeVisible();
  await show(page, STEM.speaking);
  await expect(
    page.getByText(/Your recording is saved|A recording is saved for this question/),
  ).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => keptTakes(page)).toBe(0);

  // a second take that is held on its way, and the learner presses Submit
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(CONFIRM, async (route) => {
    await gate;
    await route.continue();
  });
  await record(page);
  await expect.poll(() => keptTakes(page)).toBe(1);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  const waiting = page.getByRole('dialog', { name: 'Your recording is still uploading' });
  await expect(
    waiting.getByText('Your recording is still uploading, please stay on this page.'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(waiting).toBeVisible();
  expect(page.url()).toContain('/take');
  release();
  await page.waitForURL(/\/result$/, { timeout: 20_000 });
  await expect.poll(() => keptTakes(page)).toBe(0);
});

test('a limited listening prompt is counted, and signing out removes what the browser kept', async ({
  page,
  browserName,
}) => {
  test.setTimeout(150_000);
  await openAttempt(page);
  await show(page, STEM.listening);
  await expect(page.getByText('2 times left.')).toBeVisible();
  await page.getByRole('button', { name: 'Show transcript' }).click();
  await expect(page.getByText('The library closes at five.')).toBeVisible();
  await page.getByRole('button', { name: 'Play the audio' }).click();
  await expect(page.getByText(/1 time left\./)).toBeVisible();
  await page.reload();
  await show(page, STEM.listening);
  await expect(page.getByText('1 time left.')).toBeVisible();

  if ((await recordsIn(page, browserName)) === null) {
    // no recording to keep: put one in the browser's storage as the page would, so that its deletion is still tested
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('lms-takes', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('takes');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction('takes', 'readwrite');
            tx.objectStore('takes').put({ bytes: new ArrayBuffer(1) }, 'a:1');
            tx.onabort = () => reject(tx.error);
            tx.oncomplete = () => {
              open.result.close();
              resolve();
            };
          };
        }),
    );
  } else {
    await page.route(CONFIRM, (route) => route.abort());
    await record(page);
  }
  await expect.poll(() => keptTakes(page)).toBe(1);
  // sign out without leaving the application
  await page.goto(url('/'));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login/);
  await expect.poll(() => keptTakes(page)).toBe(0);
});
