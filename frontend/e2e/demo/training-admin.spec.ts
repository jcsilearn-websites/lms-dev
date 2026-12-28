import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, expectAccessible, HOME_HEADING, originOf, type Page, test } from '../support';

// THE ADMINISTRATOR'S TRAINING SCREENS on the demo college, against the real API: programs and batches, skills and tags, XP and
// badges, certificates, the numbers and their export, the recording counts, unlock rules read only; and the refusals. One sign-in
// (two-step) serves the whole walk.

const SLUG = 'demo-e2e';
const ORIGIN = originOf(SLUG);

interface DemoState {
  password: string;
  adminEmail: string;
  adminTotpSecret: string;
}
const state = () => JSON.parse(readFileSync(process.env.E2E_DEMO_STATE ?? '', 'utf8')) as DemoState;

/** RFC 6238, the code of the next step: the server takes one step either way and never the same one twice. */
function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + 1));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac[19] as number) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function signIn(page: Page, email: string) {
  await page.goto(`${ORIGIN}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(state().password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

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

const open = async (page: Page, path: string, heading: string | RegExp) => {
  await page.goto(`${ORIGIN}${path}`);
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
};

test('an administrator sets up and looks after training', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, state().adminEmail);
  await page.getByLabel('Code from your authenticator app').fill(totp(state().adminTotpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });

  // ---- programs: a code that is taken is refused in words; a new one gets a stage and a batch
  await open(page, '/training', 'Training programs');
  await checkScreen(page, 'programs');
  await page.getByLabel('Code').fill('IRC');
  await page.getByLabel('Title').fill('A second one');
  await page.getByRole('button', { name: 'Create program' }).click();
  await expect(page.getByRole('alert').first()).toContainText(/code/i);
  // an error stays until it is closed, as a person would close it
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await page.getByLabel('Code').fill('E2E');
  await page.getByLabel('Title').fill('Walk-through program');
  await page.getByRole('button', { name: 'Create program' }).click();
  await expect(page.getByRole('heading', { name: 'Walk-through program' })).toBeVisible();
  await page.getByLabel('New stage').fill('Foundations');
  await page.getByRole('button', { name: 'Add stage' }).click();
  await expect(page.getByLabel('Stage 1 title')).toHaveValue('Foundations');
  await page.getByLabel('New batch').fill('Pilot batch');
  await page.getByLabel('Start date').fill('2027-01-10');
  await page.getByRole('button', { name: 'Add batch' }).click();
  await page.getByRole('link', { name: 'Pilot batch' }).click();
  await expect(page.getByRole('heading', { name: 'Pilot batch' })).toBeVisible();

  // ---- people of a batch: add, then remove with the sentence about what stays
  await page.getByLabel('Find a learner').fill('charan');
  await page.getByRole('button', { name: 'Add learner Charan Kumar' }).click();
  await expect(page.getByRole('button', { name: 'Remove learner Charan Kumar' })).toBeVisible();
  await page.getByLabel('Find a trainer').fill('arjun');
  await page.getByRole('button', { name: 'Add trainer Prof. Arjun Nair' }).click();
  await expect(page.getByRole('button', { name: 'Remove trainer Prof. Arjun Nair' })).toBeVisible();
  await checkScreen(page, 'batch');
  await page.getByRole('button', { name: 'Remove learner Charan Kumar' }).click();
  await expect(page.getByRole('dialog')).toContainText('only of the classes the batch put them in');
  await page.getByRole('dialog').getByRole('button', { name: 'Remove learner' }).click();
  await expect(page.getByText('No learner yet.')).toBeVisible();

  // ---- the program with data, and its unlock rule (an administrator reads it)
  await open(page, '/training', 'Training programs');
  await page.getByRole('link', { name: 'Industry readiness certificate' }).click();
  await expect(page.getByRole('link', { name: 'IRC batch A' })).toBeVisible();
  await checkScreen(page, 'program');
  const rules = page.getByRole('link', { name: /^Unlock rules of/ });
  await rules.nth(1).click();
  await expect(page.getByText(/opens after a score of 100% in/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add rule' })).toHaveCount(0);
  await checkScreen(page, 'unlock rules');

  // ---- skills and question tags
  await open(page, '/training/skills', 'Skills');
  await page.getByLabel('Name', { exact: true }).fill('Listening carefully');
  await page.getByRole('button', { name: 'Add skill' }).click();
  await expect(page.getByLabel('Name of listening_carefully')).toBeVisible();
  const course = page.getByLabel('Course');
  await course.selectOption({ index: 1 });
  await page
    .getByRole('button', { name: /^Skills of:/ })
    .first()
    .click();
  await page.getByRole('checkbox', { name: 'Listening carefully' }).check();
  await page.getByRole('button', { name: 'Save the skills' }).click();
  await expect(page.getByText('Skills of the question saved.')).toBeVisible();
  await checkScreen(page, 'skills');

  // ---- XP and badges
  await open(page, '/training/rewards', 'XP and badges');
  await page.getByLabel('Most XP in one day').fill('600');
  await page.getByRole('button', { name: 'Save XP rules' }).click();
  await expect(page.getByText('XP rules saved.')).toBeVisible();
  await page.getByLabel('Badge name').fill('Ten lessons');
  await page.getByLabel('Counts').selectOption('items_completed');
  await page.getByLabel('Threshold').fill('10');
  await page.getByRole('button', { name: 'Add badge' }).click();
  await expect(page.getByRole('button', { name: 'Save badge Ten lessons' })).toBeVisible();
  await checkScreen(page, 'rewards');

  // ---- certificates, numbers with their export, recordings
  await open(page, '/training/certificates', 'Certificates');
  await expect(page.getByRole('listitem').getByText('Signed and valid').first()).toBeVisible();
  await checkScreen(page, 'certificates');

  // revoke with a reason, see what the public sees, issue a new one (the second step of this sign-in is still fresh)
  const revoke = page.getByRole('button', { name: /^Revoke certificate/ }).first();
  const number = /certificate (\S+) of/.exec((await revoke.getAttribute('aria-label')) ?? '')?.[1];
  await revoke.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Walk-through: issued in error');
  await expectAccessible(page, 'revoke dialog');
  await dialog.getByRole('button', { name: 'Revoke certificate' }).click();
  await expect(page.getByText(/Revoked .*: Walk-through: issued in error/)).toBeVisible();
  const outside = await page.context().browser()?.newContext();
  const anyone = (await outside?.newPage()) as Page;
  await anyone.goto(`${ORIGIN}/verify/${number}`);
  await expect(anyone.getByText('This certificate has been revoked')).toBeVisible();
  await expect(anyone.getByText(/issued in error/)).toHaveCount(0);
  await expectAccessible(anyone, 'public check of a revoked certificate');
  await outside?.close();
  await page
    .getByRole('button', { name: /^Issue a new certificate to/ })
    .first()
    .click();
  await dialog.getByRole('button', { name: 'Issue certificate' }).click();
  await expect(page.getByText(/now holds certificate|waits for platform approval/)).toBeVisible();
  await expect(dialog).toHaveCount(0);

  await open(page, '/training/analytics', 'Program analytics');
  await page.getByLabel('Program').selectOption({ label: 'Industry readiness certificate' });
  await expect(page.getByText(/learners · As of /)).toBeVisible();
  await checkScreen(page, 'program analytics');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export (CSV)' }).click();
  const csv = readFileSync(await (await download).path(), 'utf8');
  expect(csv).toContain('Program,Industry readiness certificate');
  expect(csv).toContain('As of,');
  await open(page, '/training/audio', 'Spoken answers');
  await expect(page.getByText('Held and playable')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Erasure requests' }).first()).toBeVisible();
  await checkScreen(page, 'spoken answers');
});

test('a learner is told these pages are not theirs', async ({ page }) => {
  await signIn(page, `ananya.krishnan@${SLUG}.example`);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });
  for (const path of ['/training', '/training/rewards', '/training/audio']) {
    await page.goto(`${ORIGIN}${path}`);
    await expect(page.getByText('You do not have access to this page')).toBeVisible();
  }
});

test('an instructor reaches the unlock rules from the class, adds one and removes it', async ({
  page,
}) => {
  await signIn(page, `arjun.nair@${SLUG}.example`);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible({ timeout: 20_000 });
  await page
    .locator('main')
    .getByRole('link', { name: /Data Structures/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/offerings\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/build`);
  await page.locator('main').getByRole('link', { name: 'Unlock rules' }).click();
  await expect(page.getByRole('heading', { name: /^Unlock rules: Data Structures/ })).toBeVisible();

  // a date in the past locks nothing, so the other walks see the class as it was
  await page.getByLabel('What opens').selectOption({ index: 1 });
  await page.getByLabel('When').selectOption('date');
  await page.getByLabel('Opens at').fill('2020-01-01T09:00');
  await page.getByRole('button', { name: 'Add rule' }).click();
  const remove = page.getByRole('button', { name: /^Remove the rule:.*opens on 1 Jan 2020/ });
  await expect(remove).toBeVisible();
  await checkScreen(page, 'unlock rules (instructor)');
  await remove.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove rule' }).click();
  await expect(remove).toHaveCount(0);
});
