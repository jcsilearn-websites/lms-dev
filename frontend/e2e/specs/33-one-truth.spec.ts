import { createMember, expect, HOME_HEADING, signIn, test } from '../support';

// Step 20: a number shown in two places is the same number. The learner's day streak is read by Home (`/me/dashboard`) and by
// Achievements (`/me/rewards`) through the real stack; the two answers must agree (see docs/metrics.md). Backend tests give a member a real
// streak (analytics.api.test.ts); here the stack itself is the witness.

const COLLEGE = 'e2e-one';
const EMAIL = `truth.member@${COLLEGE}.test`;

test('Home and Achievements read the same day streak', async ({ page }) => {
  await createMember(COLLEGE, EMAIL, 'Truth Member');
  await signIn(page, COLLEGE, EMAIL);
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  const [home, rewards] = await page.evaluate(async () => {
    const get = async (u: string) =>
      (await fetch(u, { headers: { 'X-Requested-With': 'lms' } })).json();
    return Promise.all([get('/api/me/dashboard'), get('/api/me/rewards')]);
  });
  expect(typeof home.streak).toBe('number');
  expect(home.streak).toBe(rewards.currentStreak);
  expect(home.dueTotal).toBeGreaterThanOrEqual(0);
  expect(home.releasedTotal).toBeGreaterThanOrEqual(home.released.length);
});
