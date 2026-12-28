import { createHmac } from 'node:crypto';
import {
  apiAs,
  createMember,
  expect,
  expectAccessible,
  expectLogo,
  HOME_HEADING,
  mailsTo,
  PASSWORD,
  type Page,
  test,
  WEB_PORT,
} from '../support';

// COMMON SIGN-IN (docs/adr/0027-common-login.md), end to end. The main address is http://localhost:<port> (no college): a learner of one
// college goes straight in, a person in two colleges chooses, an administrator gives the two-step code, a wrong password and a suspended
// member get the plain answers. The two-step part runs on the SECOND API instance (MFA_ENFORCEMENT=required, port 4175), like spec 20.

const MFA_PORT = Number(process.env.E2E_MFA_PORT ?? 4175);
const common = (port = WEB_PORT) => `http://localhost:${port}`;
const ONE = 'e2e-one';
const TWO = 'e2e-two';
const SOLO = `cl.solo@${ONE}.test`;
const BOTH = `cl.both@${ONE}.test`;
const ADMIN_TWO = `admin@${TWO}.test`;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret: string, step: number): string {
  let bits = '';
  for (const ch of secret) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const at = (mac[mac.length - 1] as number) & 0x0f;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const currentStep = () => Math.floor(Date.now() / 30_000);

async function accessibleEverywhere(page: Page, label: string) {
  await expectAccessible(page, `${label} (light)`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectAccessible(page, `${label} (dark)`);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 360, height: 740 });
  await expectAccessible(page, `${label} (360 px)`);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function commonPassword(page: Page, email: string, password = PASSWORD, port = WEB_PORT) {
  await page.goto(`${common(port)}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test.beforeAll(async () => {
  await createMember(ONE, SOLO, 'Sol Solo');
  await createMember(ONE, BOTH, 'Bea Both');
  // Bea also belongs to the second college: invited by its administrator, same person (same address and password)
  const admin = await apiAs(TWO, ADMIN_TWO);
  const invited = await admin.post('auth/invites', {
    data: { email: BOTH, role: 'member', displayName: 'Bea Both' },
  });
  await admin.dispose();
  if (!invited.ok())
    throw new Error(`inviting into the second college failed: ${invited.status()}`);
});

test('the main address shows the sign-in page, a link from the unknown-college page leads to it', async ({
  page,
}) => {
  await page.goto(`${common()}/login`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expectLogo(page.getByRole('banner'), 'the common sign-in page');
  await accessibleEverywhere(page, 'common sign-in');
  await page.goto(`${common()}/`);
  await expect(page).toHaveURL(`${common()}/login`);

  await page.goto(`http://no-such-college.localhost:${WEB_PORT}/login`);
  await expect(page.getByText(/could not find this college/i)).toBeVisible();
  await expect(page.getByRole('link', { name: /main address/i })).toHaveAttribute(
    'href',
    `${common()}/login`,
  );
});

test('a learner of one college goes straight to it, and the code is gone from the address bar', async ({
  page,
}) => {
  await commonPassword(page, SOLO);
  await page.waitForURL(new RegExp(`^http://${ONE}\\.localhost:${WEB_PORT}/`));
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  expect(page.url()).not.toContain('code=');
  expect(page.url()).not.toContain('#n=');
  // a session on the college host only
  const cookies = await page.context().cookies();
  expect(cookies.filter((c) => c.name === 'sid').map((c) => c.domain)).toEqual([
    `${ONE}.localhost`,
  ]);
});

test('a person in two colleges is shown a picker and enters the one they choose', async ({
  page,
}) => {
  // the invitation to the second college is accepted first (a pending member cannot enter)
  const link = await (await import('../support')).mailLink(BOTH);
  const token = new URL(link).searchParams.get('token') ?? '';
  expect(token).toBeTruthy();
  const acceptHost = `${TWO}.localhost:${WEB_PORT}`;
  const { request } = await import('@playwright/test');
  const anon = await request.newContext({
    baseURL: `http://127.0.0.1:${WEB_PORT}/api/`,
    extraHTTPHeaders: {
      host: acceptHost,
      origin: `http://${acceptHost}`,
      'x-requested-with': 'lms',
    },
  });
  await anon.post('auth/invites/accept', { data: { token, password: PASSWORD } });
  await anon.dispose();

  await commonPassword(page, BOTH);
  await expect(page.getByRole('heading', { name: 'Choose your college' })).toBeVisible();
  await accessibleEverywhere(page, 'college picker');
  await page.getByRole('radio', { name: new RegExp(`Tenant ${TWO}`) }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(new RegExp(`^http://${TWO}\\.localhost:${WEB_PORT}/`));
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
});

test('a wrong password and an unknown address get the same plain answer', async ({ page }) => {
  await commonPassword(page, SOLO, 'wrong-password-123');
  const wrong = await page.getByRole('alert').textContent();
  await commonPassword(page, 'nobody@e2e-one.test', 'wrong-password-123');
  await expect(page.getByRole('alert')).toHaveText(wrong ?? '');
  await expect(page).toHaveURL(`${common()}/login`);
});

test('a suspended member is told nothing about colleges and cannot enter', async ({ page }) => {
  // sam.suspend is suspended by the members spec when it ran before; make sure of it here
  const admin = await apiAs(ONE, `admin@${ONE}.test`);
  const list = await (await admin.get('members', { params: { q: 'sam' } })).json();
  const sam = (list.items as { userId: string; email: string; status: string }[]).find((m) =>
    m.email.startsWith('sam.suspend'),
  );
  if (sam && sam.status === 'active') {
    await admin.post(`members/${sam.userId}/suspend`, { data: {} });
  }
  await admin.dispose();
  await commonPassword(page, 'sam.suspend@e2e-one.test');
  await expect(page.getByText(/not an active member of any college/i)).toBeVisible();
  await expect(page).toHaveURL(`${common()}/login`);
});

test('an administrator: password, the two-step code, then the college', async ({ browser }) => {
  test.setTimeout(240_000);
  // enrolment is forced on the second instance: password, "check your email", the link, the password again, the first code
  const first = await (await browser.newContext()).newPage();
  await commonPassword(first, ADMIN_TWO, PASSWORD, MFA_PORT);
  await expect(first.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const deadline = Date.now() + 30_000;
  let link: string | undefined;
  while (!link && Date.now() < deadline) {
    const mail = [...mailsTo(ADMIN_TWO)]
      .reverse()
      .find((m) => m.text.includes('/mfa/enrol?token='));
    link = mail && /(https?:\/\/\S+\/mfa\/enrol\?token=[A-Za-z0-9_-]+)/.exec(mail.text)?.[1];
    if (!link) await new Promise((r) => setTimeout(r, 300));
  }
  if (!link) throw new Error('no enrolment link');
  await first.goto(link.replace(`:${WEB_PORT}`, `:${MFA_PORT}`));
  await first.getByLabel('Password').fill(PASSWORD);
  await first.getByRole('button', { name: 'Continue' }).click();
  await first.getByText('Cannot scan the code?').click();
  const secret = ((await first.getByTestId('totp-secret').textContent()) ?? '').trim();
  let step = currentStep();
  await first.getByLabel('Code from your authenticator app').fill(totp(secret, step));
  await first.getByRole('button', { name: 'Confirm' }).click();
  await expect(first.getByRole('list', { name: 'Recovery codes' })).toBeVisible();
  await first.context().close();

  // now through the common address: password, then the code step, then the college
  const page = await (await browser.newContext()).newPage();
  await commonPassword(page, ADMIN_TWO, PASSWORD, MFA_PORT);
  await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toBeVisible();
  await accessibleEverywhere(page, 'common two-step code');
  step = Math.max(step + 1, currentStep());
  while (step > currentStep() + 1) await new Promise((r) => setTimeout(r, 500));
  await page.getByLabel('Code from your authenticator app').fill(totp(secret, step));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(new RegExp(`^http://${TWO}\\.localhost:`));
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
});
