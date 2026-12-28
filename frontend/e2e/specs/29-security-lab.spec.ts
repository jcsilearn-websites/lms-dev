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

// AI Skills Lab part 4, in a real browser with the real API: the rules gate, the SOC log questions (partial then full), the code review (partial then
// full, explanations), the offline flags (a wrong flag, a right one, the lockout), the attempt cap, and the staff page a learner cannot reach.
// The expected values are looked up through the audited staff route and typed in like a learner would.

const COLLEGE = 'e2e-one';
const EMAIL = 'sam.security@e2e-one.test';

type Key = { questions: { id: string; expected: string }[] };

test('a learner accepts the rules, answers logs, reviews code and captures flags', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await createMember(COLLEGE, EMAIL, 'Sam Security');
  const admin = await apiAs(COLLEGE, `admin@${COLLEGE}.test`);
  const ids: Record<string, string> = {};
  const keys: Record<string, Key> = {};
  try {
    expect((await admin.patch('ailab/settings', { data: { enabled: true } })).ok()).toBe(true);
    const listed = await (await admin.get('ailab/manage/security/challenges')).json();
    for (const a of listed.available as { key: string }[]) {
      const made = await admin.post('ailab/manage/security/challenges', { data: { key: a.key } });
      expect(made.ok(), await made.text()).toBe(true);
    }
    const all = await (await admin.get('ailab/manage/security/challenges')).json();
    for (const c of all.items as { id: string; key: string }[]) {
      ids[c.key] = c.id;
      const patch = await admin.patch(`ailab/manage/security/challenges/${c.id}`, {
        data: { status: 'published', attemptsCap: 3 },
      });
      expect(patch.ok(), await patch.text()).toBe(true);
    }
    const members = await (await admin.get('members?q=sam')).json();
    const membershipId = members.items.find((m: { email: string }) => m.email === EMAIL).id;
    for (const [k, id] of Object.entries(ids))
      keys[k] = await (
        await admin.get(`ailab/manage/security/challenges/${id}/members/${membershipId}/answer-key`)
      ).json();
  } finally {
    await admin.dispose();
  }
  const soc = 'soc-log-analysis';
  const review = 'secure-code-review';
  const ctf = 'offline-ctf';
  for (const k of [soc, review, ctf]) expect(ids[k], `${k} is set up`).toBeTruthy();

  await signIn(page, COLLEGE, EMAIL);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.goto(`${originOf(COLLEGE)}/ailab`);
  await page.getByRole('link', { name: /Open Cyber Security & Ethical Hacking/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Cyber Security & Ethical Hacking', level: 1 }),
  ).toBeVisible();

  // the rules gate: no challenge until the box is ticked
  await expect(page.getByRole('button', { name: 'Accept and continue' })).toBeDisabled();
  await expectAccessible(page, 'Security rules (light)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Security rules (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByLabel(/I have read these rules/).check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('link', { name: /^Open / }).first()).toBeVisible();
  await expectAccessible(page, 'Security home (light)');

  // SOC log analysis: files, a partial submit, then every answer
  await page.goto(`${originOf(COLLEGE)}/ailab/security/${ids[soc]}`);
  const zip = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download all files/ }).click();
  expect((await zip).suggestedFilename()).toMatch(/\.zip$/);
  await expectAccessible(page, 'Log analysis (light)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, 'Log analysis (dark)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Log analysis (360 px)');
  await page.setViewportSize({ width: 1280, height: 720 });
  const socKey = keys[soc] as Key;
  const boxes = page.getByRole('textbox');
  await boxes.nth(0).fill(socKey.questions[0]?.expected ?? '');
  await boxes.nth(1).fill(socKey.questions[1]?.expected ?? '');
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByText(/Score [0-9]+ out of 100: 2 of 8 correct/)).toBeVisible();
  await expect(page.getByText('2 of 3 attempts left')).toBeVisible();
  for (const [n, q] of socKey.questions.entries()) await boxes.nth(n).fill(q.expected);
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await expect(page.getByText(/Score 100 out of 100: 8 of 8 correct/)).toBeVisible();
  await page.getByRole('tab', { name: 'My attempts' }).click();
  await expect(page.getByText(/^Attempt 2: score 100/)).toBeVisible();
  await page.getByRole('tab', { name: 'Leaderboard' }).click();
  await expect(page.getByRole('row').filter({ hasText: '(you)' })).toBeVisible();
  await expectAccessible(page, 'Security leaderboard (light)');

  // code review: lines of the first snippet only (partial), then everything; explanations appear for the solved ones
  const learner = await apiAs(COLLEGE, EMAIL);
  try {
    const detail = await (await learner.get(`ailab/security/challenges/${ids[review]}`)).json();
    // a learner response carries no answer: no explanation before an attempt
    expect(detail.snippets.every((s: { explanation: unknown }) => s.explanation === null)).toBe(
      true,
    );
    await page.goto(`${originOf(COLLEGE)}/ailab/security/${ids[review]}`);
    await expect(page.getByText(/nothing is ever run/)).toBeVisible();
    await expectAccessible(page, 'Code review (light)');
    await page.setViewportSize({ width: 360, height: 740 });
    await expectAccessible(page, 'Code review (360 px)');
    await page.setViewportSize({ width: 1280, height: 720 });
    const rk = (keys[review] as Key).questions;
    type Snip = { id: string; code: string[]; options: { id: string; text: string }[] };
    const snippets = detail.snippets as Snip[];
    const want = (sid: string, part: string) =>
      rk.find((q) => q.id === `${sid}.${part}`)?.expected ?? '';
    const lineBoxes = page.locator('input[type="checkbox"][aria-label^="Line "]');
    const radios = page.getByRole('radio');
    const lineOffset = (idx: number) =>
      snippets.slice(0, idx).reduce((sum, x) => sum + x.code.length, 0);
    const radioOffset = (idx: number) =>
      snippets.slice(0, idx).reduce((sum, x) => sum + x.options.length, 0);
    const fill = async (idx: number, all: boolean) => {
      const sn = snippets[idx] as Snip;
      for (const n of want(sn.id, 'lines').split(','))
        await lineBoxes.nth(lineOffset(idx) + Number(n) - 1).check();
      if (!all) return;
      await page.getByRole('combobox').nth(idx).selectOption(want(sn.id, 'class'));
      const which = sn.options.findIndex((o) => o.id === want(sn.id, 'fix'));
      await radios.nth(radioOffset(idx) + which).check();
    };
    await fill(0, false);
    await page.getByRole('button', { name: 'Submit answers' }).click();
    await expect(
      page.getByText(/Score [0-9]+ out of 100: 1 of [0-9]+ parts correct/),
    ).toBeVisible();
    await expect(page.getByText('2 of 3 attempts left')).toBeVisible();
    await expect(page.getByText('Explanation', { exact: true })).toHaveCount(0);

    // fill every snippet completely (the first one's lines are still ticked)
    for (const idx of snippets.keys()) {
      if (idx === 0) {
        const sn = snippets[0] as Snip;
        await page.getByRole('combobox').nth(0).selectOption(want(sn.id, 'class'));
        const which = sn.options.findIndex((o) => o.id === want(sn.id, 'fix'));
        await radios.nth(which).check();
      } else await fill(idx, true);
    }
    await page.getByRole('button', { name: 'Submit answers' }).click();
    await expect(page.getByText(/Score 100 out of 100/)).toBeVisible();
    await expect(page.getByText('Explanation', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Submit answers' }).click();
    await expect(page.getByText('No attempts left')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit answers' })).toBeDisabled();

    // flags: the lockout is reached through the API, the wrong and right flags through the page
    const flags = (keys[ctf] as Key).questions;
    const xor = flags.find((q) => q.id === 'xor');
    expect(xor).toBeTruthy();
    for (let n = 0; n < 10; n++) {
      const r = await learner.post(`ailab/security/challenges/${ids[ctf]}/flags/xor`, {
        data: { flag: `JCS{${'0'.repeat(15)}${n.toString(16)}}` },
      });
      expect(r.ok(), await r.text()).toBe(true);
    }
    await page.goto(`${originOf(COLLEGE)}/ailab/security/${ids[ctf]}`);
    await expect(page.getByText(/Locked until/)).toBeVisible();
    await expect(page.getByLabel(/Flag for "[^"]*"/).nth(2)).toBeDisabled();
    await expectAccessible(page, 'Flags (light)');
    await page.setViewportSize({ width: 360, height: 740 });
    await expectAccessible(page, 'Flags (360 px)');
    await page.setViewportSize({ width: 1280, height: 720 });
    const shiftBox = page.getByLabel(/Flag for "/).first();
    await shiftBox.fill('JCS{0000000000000000}');
    await page.getByRole('button', { name: 'Submit flag' }).first().click();
    await expect(page.getByText(/not the flag|not correct|wrong/i).first()).toBeVisible();
    await shiftBox.fill(flags.find((q) => q.id === 'shift')?.expected ?? '');
    await page.getByRole('button', { name: 'Submit flag' }).first().click();
    await expect(page.getByText('Solved').first()).toBeVisible();
    // a flag never appears in a learner's own listing
    const text = await page.locator('main').textContent();
    expect(text).not.toContain(xor?.expected ?? 'x');
  } finally {
    await learner.dispose();
  }

  // the staff page is closed to a learner, in the browser and at the API
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/security`);
  await expect(page.getByText('This page is for administrators')).toBeVisible();
  const again = await apiAs(COLLEGE, EMAIL);
  try {
    expect((await again.get('ailab/manage/security/challenges')).status()).toBe(403);
  } finally {
    await again.dispose();
  }
});

test('an administrator manages the security challenges and looks up an answer key (audited)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsAdmin(page, COLLEGE);
  await page.goto(`${originOf(COLLEGE)}/ailab/manage/security`);
  await expect(
    page.getByRole('heading', { name: 'Manage security challenges', level: 1 }),
  ).toBeVisible();
  await page.getByLabel('Attempts for each learner').first().fill('4');
  await page.getByRole('button', { name: 'Save changes' }).first().click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText(/written to the audit log with your name/).first()).toBeVisible();
  await page.getByLabel('Find a learner by name or e-mail').first().fill('sam');
  await page.getByRole('button', { name: 'Search' }).first().click();
  await page.getByRole('button', { name: 'Show expected answers' }).first().click();
  await expect(page.getByRole('table', { name: /Expected answers of/ })).toBeVisible();
  await expectAccessible(page, 'Security staff page (light)');
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, 'Security staff page (360 px)');
});
