#!/usr/bin/env node
// Screenshots of every screen for each role, at 1280 px and 360 px, in light and dark, against the DEMO COLLEGE
// (docs/demo-walkthrough.md) seeded into a fresh lms_e2e. Also reports pages that scroll sideways.
//
//   node scripts/ui-review.mjs <before|after>     -> docs/ui-review/<before|after>/<role>--<screen>--<width>-<theme>.jpg
//   UI_ONLY=auth,learner ...                      only these roles (auth | admin | instructor | assistant | learner | platform)
//   UI_SCREENS=<regex>                            only the screenshots whose name (role--screen) matches
//   E2E_SKIP_BUILD=1                              reuse dist/
// <before|after> may be a sub-folder, e.g. palette/before.
//   UI_ONLY=irc node scripts/ui-review.mjs irc    the training screens at 1280, 768 and 360 px

import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { FRONTEND, MFA_WEB_PORT, ROOT, run, WEB_PORT, withStack } from './stack.mjs';

const PHASE = process.argv[2] ?? 'after';
const OUT = join(ROOT, 'docs', 'ui-review', PHASE);
const SLUG = 'demo-e2e';
const STATE_DIR = join(FRONTEND, '.e2e-tmp', 'demo');
const ONLY = (process.env.UI_ONLY ?? '').split(',').filter(Boolean);
const wants = (role) => ONLY.length === 0 || ONLY.includes(role);
const SCREENS = process.env.UI_SCREENS ? new RegExp(process.env.UI_SCREENS) : null;
const kept = (name) => !SCREENS || SCREENS.test(name);

const VARIANTS = [
  { id: '1280-light', viewport: { width: 1280, height: 800 }, scheme: 'light' },
  { id: '1280-dark', viewport: { width: 1280, height: 800 }, scheme: 'dark' },
  { id: '360-light', viewport: { width: 360, height: 780 }, scheme: 'light' },
  { id: '360-dark', viewport: { width: 360, height: 780 }, scheme: 'dark' },
];

function seed(serviceEnv) {
  console.log('> seeding the demo college');
  rmSync(STATE_DIR, { recursive: true, force: true });
  const done = run(
    'pnpm',
    ['--filter', '@lms/backend', 'exec', 'tsx', 'src/cli/demo.ts', 'seed', '--slug', SLUG],
    { env: { ...serviceEnv, MFA_ENFORCEMENT: 'required', DEMO_STATE_DIR: STATE_DIR } },
  );
  if (done.status !== 0) {
    process.stderr.write(done.stderr ?? '');
    throw new Error('the demo seed failed');
  }
}

/** RFC 6238 code of the next step (the seed's enrolment may have used the current one). */
function totp(secret, ahead = 1) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const IRC_VARIANTS = [
  VARIANTS[0],
  { id: '768-light', viewport: { width: 768, height: 1024 }, scheme: 'light' },
  VARIANTS[2],
];

const overflows = [];
const failures = [];

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page
    .waitForFunction(
      () => !document.querySelector('.skeleton, [role="status"][aria-label]'),
      null,
      {
        timeout: 5_000,
      },
    )
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

async function shot(page, variant, name) {
  if (!kept(name)) return;
  await settle(page);
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  if (size.width > variant.viewport.width + 1)
    overflows.push(`${name} ${variant.id}: ${size.width}px wide`);
  const height = Math.min(Math.max(size.height, variant.viewport.height), 2200);
  await page.screenshot({
    path: join(OUT, `${name}--${variant.id}.jpg`),
    type: 'jpeg',
    quality: 60,
    fullPage: true,
    clip: { x: 0, y: 0, width: variant.viewport.width, height },
  });
}

/** Opens each [name, path, prepare?] in the page and shoots it. A screen that fails is reported, not fatal. */
async function tour(page, origin, variant, role, screens) {
  for (const [name, path, prepare] of screens) {
    if (!path || !kept(`${role}--${name}`)) continue;
    try {
      await page.goto(`${origin}${path}`);
      await settle(page);
      if (prepare) await prepare(page);
      await shot(page, variant, `${role}--${name}`);
    } catch (err) {
      failures.push(`${role}--${name} ${variant.id}: ${String(err.message).split('\n')[0]}`);
    }
  }
}

const hrefs = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main a[href]')].map((a) => ({
      href: new URL(a.href).pathname + new URL(a.href).search,
      text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );

async function linksOn(page, url) {
  await page.goto(url);
  await settle(page);
  return hrefs(page);
}
const find = (links, text, path = /./) =>
  links.find((l) => text.test(l.text) && path.test(l.href))?.href;

await withStack(
  async ({ password: e2ePassword, mailFile }) => {
    mkdirSync(OUT, { recursive: true });
    const demo = JSON.parse(readFileSync(join(STATE_DIR, `${SLUG}.json`), 'utf8'));
    const origin = `http://${SLUG}.localhost:${MFA_WEB_PORT}`;
    const adminOrigin = `http://admin.localhost:${WEB_PORT}`;
    const mail = (local) => `${local}@${SLUG}.example`;
    const browser = await chromium.launch();
    const context = (variant, storageState) =>
      browser.newContext({
        viewport: variant.viewport,
        colorScheme: variant.scheme,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        ...(storageState ? { storageState } : {}),
      });

    async function signInForm(page, base, email, password) {
      await page.goto(`${base}/login`);
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    }

    // ------------------------------------------------------------------------------ the public screens
    if (wants('auth')) {
      const mfaOrigin = (slug) => `http://${slug}.localhost:${MFA_WEB_PORT}`;
      const enrollers = [
        ['admin', 'mfa-root1@e2e.test'],
        ['admin', 'mfa-root2@e2e.test'],
        ['admin', 'mfa-root3@e2e.test'],
        ['e2e-one', 'admin@e2e-one.test'],
      ];
      for (const [i, variant] of VARIANTS.entries()) {
        console.log(`> public screens ${variant.id}`);
        const ctx = await context(variant);
        const page = await ctx.newPage();
        await tour(page, origin, variant, 'auth', [
          ['login', '/login'],
          [
            'login-validation',
            '/login',
            (p) => p.getByRole('button', { name: 'Sign in', exact: true }).click(),
          ],
          [
            'login-wrong-password',
            '/login',
            async (p) => {
              await p.getByLabel('Email').fill(mail('ananya.krishnan'));
              await p.getByLabel('Password', { exact: true }).fill('not-the-right-password');
              await p.getByRole('button', { name: 'Sign in', exact: true }).click();
              await p.getByRole('alert').first().waitFor();
            },
          ],
          ['forgot-password', '/forgot-password'],
          ['reset-password', '/reset-password?token=not-a-real-token-000000000000'],
          ['accept-invite', '/accept-invite?token=not-a-real-token-000000000000'],
          ['unsubscribe', '/unsubscribe?t=not-a-real-token'],
        ]);
        await tour(page, `http://no-such-college.localhost:${MFA_WEB_PORT}`, variant, 'auth', [
          ['college-not-found', '/login'],
        ]);
        try {
          await signInForm(page, origin, demo.adminEmail, demo.password);
          await page.getByLabel('Code from your authenticator app').waitFor();
          await shot(page, variant, 'auth--two-step-code');
          await page.getByRole('button', { name: /recovery code/i }).click();
          await shot(page, variant, 'auth--two-step-recovery');
        } catch (err) {
          failures.push(`two-step ${variant.id}: ${err.message.split('\n')[0]}`);
        }
        try {
          const [slug, email] = enrollers[i];
          const base = mfaOrigin(slug);
          await ctx.clearCookies();
          await signInForm(page, base, email, e2ePassword);
          await page.getByRole('heading', { name: 'Check your email' }).waitFor();
          await shot(page, variant, 'auth--enrol-check-email');
          let link;
          for (let n = 0; n < 60 && !link; n++) {
            const found = readFileSync(mailFile, 'utf8')
              .split('\n')
              .filter(Boolean)
              .map((l) => JSON.parse(l))
              .reverse()
              .find((m) => m.to === email && /mfa\/enrol/.test(m.text));
            link =
              found && /(https?:\/\/\S+\/mfa\/enrol\?token=[A-Za-z0-9_-]+)/.exec(found.text)?.[1];
            if (!link) await new Promise((r) => setTimeout(r, 300));
          }
          await page.goto(link);
          await shot(page, variant, 'auth--enrol-password');
          await page
            .getByLabel(/password/i)
            .first()
            .fill(e2ePassword);
          await page.locator('form button[type="submit"]').first().click();
          await page.locator('svg path').first().waitFor();
          await page.waitForTimeout(800);
          await shot(page, variant, 'auth--enrol-authenticator');
        } catch (err) {
          failures.push(`enrolment ${variant.id}: ${err.message.split('\n')[0]}`);
        }
        await ctx.close();
      }
    }

    // ------------------------------------------------------------------------------ signing in once per role
    async function session(base, email, password, secret) {
      const ctx = await context(VARIANTS[0]);
      const page = await ctx.newPage();
      await signInForm(page, base, email, password);
      if (secret) {
        await page.getByLabel('Code from your authenticator app').fill(totp(secret));
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      }
      await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
      await settle(page);
      return { ctx, page, state: await ctx.storageState() };
    }

    async function everyVariant(role, base, state, screens, extra, variants = VARIANTS) {
      for (const variant of variants) {
        console.log(`> ${role} ${variant.id}`);
        const ctx = await context(variant, state);
        const page = await ctx.newPage();
        await tour(page, base, variant, role, screens);
        if (extra) await extra(page, variant);
        await ctx.close();
      }
    }

    const shellScreens = (role) => async (page, variant) => {
      if (!kept(`${role}--menu`)) return;
      try {
        await page.goto(`${origin}/`);
        await settle(page);
        const phone = variant.viewport.width < 1024;
        await page.getByRole('button', { name: phone ? 'Open menu' : /^Account:/ }).click();
        await page.waitForTimeout(300);
        await page.screenshot({
          path: join(OUT, `${role}--menu--${variant.id}.jpg`),
          type: 'jpeg',
          quality: 60,
        });
      } catch (err) {
        failures.push(`${role}--menu ${variant.id}: ${err.message.split('\n')[0]}`);
      }
    };

    async function courseScreens(page, title) {
      const home = await linksOn(page, `${origin}/`);
      const course = find(home, new RegExp(title), /^\/offerings\/[0-9a-f-]+$/);
      const outline = await linksOn(page, `${origin}${course}`);
      return { course, outline };
    }

    // ------------------------------------------------------------------------------ institution admin
    if (wants('admin')) {
      const { ctx, page, state } = await session(
        origin,
        demo.adminEmail,
        demo.password,
        demo.adminTotpSecret,
      );
      const members = await linksOn(page, `${origin}/members`);
      const offerings = await linksOn(page, `${origin}/offerings`);
      const cs = find(offerings, /./, /^\/offerings\/[0-9a-f-]+$/);
      const gradebooks = await linksOn(page, `${origin}/gradebooks`);
      // one import to look at: a small file with one bad row
      let importPath;
      try {
        await page.goto(`${origin}/imports`);
        await settle(page);
        await page
          .locator('input[type="file"]')
          .first()
          .setInputFiles({
            name: 'new-students.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from(
              `email,full_name,register_number,department_code,program_code,batch,section\nnew.one@${SLUG}.example,New One,NCE25CS901,CSE,BE-CSE,2025-2029,A\nbad-address,Bad Row,NCE25CS902,CSE,BE-CSE,2025-2029,A\n`,
            ),
          });
        await page
          .getByRole('button', { name: /upload|check|import/i })
          .first()
          .click();
        await page.waitForURL(/\/imports\/[0-9a-f-]+/, { timeout: 20_000 });
        importPath = new URL(page.url()).pathname;
        await page.waitForTimeout(3000);
      } catch (err) {
        failures.push(`import set-up: ${err.message.split('\n')[0]}`);
      }
      await ctx.close();
      await everyVariant(
        'admin',
        origin,
        state,
        [
          ['home', '/'],
          ['members', '/members'],
          ['member-detail', find(members, /Ananya/, /^\/members\//)],
          ['courses', '/courses'],
          ['offerings', '/offerings'],
          ['offering', cs],
          ['offering-people', cs && `${cs}/people`],
          ['academics', '/academics'],
          ['imports', '/imports'],
          ['import-detail', importPath],
          ['college-dashboard', '/college-dashboard'],
          ['gradebook-approvals', '/gradebooks'],
          ['gradebook-review', find(gradebooks, /CS201/, /gradebook/)],
          ['grade-scales', '/grade-scales'],
          ['audit', '/audit'],
          ['settings', '/settings'],
          ['analytics-settings', '/analytics-settings'],
          ['notification-settings', '/settings/notifications'],
          ['email-suppressions', '/settings/email'],
          ['erasure-requests', '/privacy/erasure'],
          ['security', '/me/security'],
          ['notifications', '/notifications'],
        ],
        shellScreens('admin'),
      );
    }

    // ------------------------------------------------------------------------------ instructor
    if (wants('instructor')) {
      const { ctx, page, state } = await session(origin, mail('arjun.nair'), demo.password);
      const { course, outline } = await courseScreens(page, 'Data Structures');
      const build = await linksOn(page, `${origin}${course}/build`);
      const bank = find(outline, /Question bank/i) ?? find(build, /Question bank/i);
      const courseId = bank?.split('/')[2];
      const quiz = find(outline, /Timed quiz/, /items/);
      const essay = find(outline, /Assignment 2/, /items/);
      const lecture = find(outline, /Lecture 2/, /items/);
      const grading = build.find(
        (l) => /^Grading$/.test(l.text) && /\/grading$/.test(l.href) && !/assignment/.test(l.href),
      )?.href;
      const assignmentGrading = build.find((l) => /assignment\/grading/.test(l.href))?.href;
      let learner;
      if (assignmentGrading) {
        await page.goto(`${origin}${assignmentGrading}`);
        await settle(page);
        try {
          await page
            .locator('main button, main a')
            .filter({ hasText: 'Ananya Krishnan' })
            .first()
            .click({ timeout: 5_000 });
          await settle(page);
          learner = new URL(page.url()).pathname + new URL(page.url()).search;
        } catch {}
      }
      await ctx.close();
      await everyVariant(
        'instructor',
        origin,
        state,
        [
          ['home', '/'],
          ['courses', '/courses'],
          ['course', course],
          ['builder', `${course}/build`],
          ['people', `${course}/people`],
          ['video-item', lecture],
          ['quiz-item', quiz],
          ['assessment-builder', quiz && `${quiz}/assessment`],
          ['assessment-grading', grading],
          ['assignment-item', essay],
          ['assignment-builder', essay && `${essay}/assignment`],
          ['assignment-grading', assignmentGrading],
          ['assignment-grading-learner', learner],
          ['question-bank', bank],
          ['rubrics', courseId && `/courses/${courseId}/rubrics`],
          ['gradebook', `${course}/gradebook`],
          ['class-progress', `${course}/progress`],
          ['course-dashboard', `${course}/dashboard`],
          ['at-risk', `${course}/at-risk`],
          ['teaching', '/teaching'],
          ['notifications', '/notifications'],
          ['profile', '/me'],
        ],
        shellScreens('instructor'),
      );
    }

    // ------------------------------------------------------------------------------ assistant
    if (wants('assistant')) {
      const { ctx, page, state } = await session(origin, mail('karthik.iyer'), demo.password);
      const { course } = await courseScreens(page, 'Data Structures');
      await ctx.close();
      await everyVariant(
        'assistant',
        origin,
        state,
        [
          ['home', '/'],
          ['course', course],
          ['gradebook', `${course}/gradebook`],
          ['class-progress', `${course}/progress`],
          ['teaching', '/teaching'],
        ],
        shellScreens('assistant'),
      );
    }

    // ------------------------------------------------------------------------------ learner
    if (wants('learner')) {
      const { ctx, page, state } = await session(origin, mail('ananya.krishnan'), demo.password);
      const { course, outline } = await courseScreens(page, 'Data Structures');
      const lecture = find(outline, /Lecture 2/, /items/);
      const reading = find(outline, /Stacks in everyday/, /items/);
      const quiz = find(outline, /Timed quiz/, /items/);
      const done = find(outline, /Assignment 1/, /items/);
      const open = find(outline, /Assignment 2/, /items/);
      const unit = find(outline, /Unit test 1/, /items/);
      let result;
      if (unit) {
        const links = await linksOn(page, `${origin}${unit}`);
        result = find(links, /./, /\/result$/);
      }
      await ctx.close();
      await everyVariant(
        'learner',
        origin,
        state,
        [
          ['home', '/'],
          ['course', course],
          ['reading', reading],
          ['video', lecture],
          [
            'video-playing',
            lecture,
            async (p) => {
              await p.getByRole('button', { name: /play/i }).first().click();
              await p.waitForTimeout(2500);
            },
          ],
          ['quiz-start', quiz],
          ['quiz-done', unit],
          ['quiz-result', result],
          ['assignment-graded', done],
          ['assignment-open', open],
          ['grades', `${course}/grades`],
          ['notifications', '/notifications'],
          ['notification-preferences', '/me/notifications'],
          ['profile', '/me'],
          ['my-data', '/me/data'],
          ['security', '/me/security'],
          ['not-allowed', '/offerings/00000000-0000-7000-8000-000000000000'],
        ],
        shellScreens('learner'),
      );
      // the exam itself: one attempt, looked at in every variant, then handed in
      if (quiz) {
        const first = await context(VARIANTS[2], state);
        const p = await first.newPage();
        try {
          await p.goto(`${origin}${quiz}`);
          await settle(p);
          await p.getByRole('button', { name: 'Start' }).click();
          const confirm = p.locator('dialog[open]').getByRole('button', { name: /start/i });
          if (await confirm.count()) await confirm.first().click();
          await p.waitForURL(/\/take$/, { timeout: 15_000 });
          const take = new URL(p.url()).pathname;
          await first.close();
          await everyVariant('learner', origin, state, [
            ['exam', take],
            [
              'exam-offline',
              take,
              async (page2) => {
                await page2.context().setOffline(true);
                await page2
                  .locator('main input[type="radio"], main input[type="checkbox"]')
                  .first()
                  .check();
                await page2.waitForTimeout(2500);
              },
            ],
          ]);
        } catch (err) {
          failures.push(`exam: ${err.message.split('\n')[0]}`);
          await first.close().catch(() => {});
        }
      }
    }

    // ------------------------------------------------------------------------------ the training screens (IRC)
    if (wants('irc')) {
      const shots = (state, role, screens) =>
        everyVariant(role, origin, state, screens, undefined, IRC_VARIANTS);

      const learner = await session(origin, mail('ananya.krishnan'), demo.password);
      const mine = await linksOn(learner.page, `${origin}/learn`);
      const certs = await linksOn(learner.page, `${origin}/learn/certificates`);
      const { outline } = await courseScreens(learner.page, 'Data Structures');
      const practice = find(outline, /Practice: communication/, /items/);
      let take;
      try {
        await learner.page.goto(`${origin}${practice}`);
        await learner.page.getByRole('button', { name: /^(Start|Start another attempt)$/ }).click();
        const confirm = learner.page
          .locator('dialog[open]')
          .getByRole('button', { name: /start/i });
        if (await confirm.count()) await confirm.first().click();
        await learner.page.waitForURL(/\/take$/, { timeout: 15_000 });
        take = new URL(learner.page.url()).pathname;
      } catch (err) {
        failures.push(`practice quiz: ${err.message.split('\n')[0]}`);
      }
      await learner.ctx.close();
      const question = (n) => (p) =>
        p
          .getByRole('navigation', { name: 'Questions' })
          .getByRole('button', { name: new RegExp(`^Question ${n},`) })
          .click();
      await shots(learner.state, 'irc-learner', [
        ['programs', '/learn'],
        ['program', find(mine, /./, /^\/learn\/programs\//)],
        ['achievements', '/learn/achievements'],
        ['leaderboards', '/learn/leaderboards'],
        ['certificates', '/learn/certificates'],
        ['certificate-check', find(certs, /./, /^\/verify\//)],
        ['certificate-not-found', '/verify/AAAAAAAAAAAAAAAAA'],
        ...['matching', 'ordering', 'fill-in', 'listening', 'writing', 'speaking'].map(
          (kind, i) => [`exam-${kind}`, take, question(i + 1)],
        ),
      ]);

      const trainer = await session(origin, mail('arjun.nair'), demo.password);
      const queue = await linksOn(trainer.page, `${origin}/trainer`);
      const course = await courseScreens(trainer.page, 'Data Structures');
      const build = await linksOn(trainer.page, `${origin}${course.course}/build`);
      const bank = find(build, /Question bank/);
      await trainer.ctx.close();
      await shots(trainer.state, 'irc-trainer', [
        ['grading-queue', '/trainer'],
        ['attempt', find(queue, /./, /^\/trainer\/attempts\//)],
        ['batch-analytics', '/trainer/batches'],
        ['question-import', bank && `/trainer/import/${bank.split('/')[2]}`],
        ['question-editor', bank && `${bank}?new=single_choice`],
        ['question-editor-listening', bank && `${bank}?new=listening`],
        ['unlock-rules', find(build, /Unlock rules/)],
      ]);

      const admin = await session(origin, demo.adminEmail, demo.password, demo.adminTotpSecret);
      const programs = await linksOn(admin.page, `${origin}/training`);
      const program = find(programs, /Industry readiness/, /^\/training\/programs\//);
      const detail = await linksOn(admin.page, `${origin}${program}`);
      await admin.ctx.close();
      await shots(admin.state, 'irc-admin', [
        ['programs', '/training'],
        // the pickers fill in a moment after the first paint
        ['program', program, (p) => p.waitForTimeout(2500)],
        ['batch', find(detail, /IRC batch A/, /^\/training\/batches\//)],
        ['skills', '/training/skills'],
        ['rewards', '/training/rewards'],
        ['certificates', '/training/certificates'],
        [
          'analytics',
          '/training/analytics',
          (p) => p.getByLabel('Program').selectOption({ label: 'Industry readiness certificate' }),
        ],
        ['spoken-answers', '/training/audio'],
        // the second class is the one with the demo's rule
        ['unlock-rules', detail.filter((l) => /Unlock rules/.test(l.text))[1]?.href],
        [
          'unlock-overrides',
          (() => {
            const rules = detail.filter((l) => /Unlock rules/.test(l.text))[1]?.href;
            return rules && `/offerings/${rules.split('/').pop()}/overrides`;
          })(),
        ],
      ]);
    }

    // ------------------------------------------------------------------------------ platform admin
    if (wants('platform')) {
      const { ctx, page, state } = await session(adminOrigin, 'root@e2e.test', e2ePassword);
      const colleges = await linksOn(page, `${adminOrigin}/colleges`);
      const college = find(colleges, /./, /^\/colleges\/[0-9a-f-]+$/);
      await ctx.close();
      await everyVariant('platform', adminOrigin, state, [
        ['colleges', '/colleges'],
        ['college-detail', college],
        ['usage', '/usage'],
        ['audit', '/platform-audit'],
        ['account-erasures', '/account-erasures'],
        ['mfa-resets', '/platform/mfa-resets'],
        ['security', '/me/security'],
        ['notifications', '/notifications'],
      ]);
    }

    await browser.close();
  },
  { mfa: true, prepare: seed },
);

const report = [
  `sideways scrolling (${overflows.length}):`,
  ...overflows,
  '',
  `screens that could not be captured (${failures.length}):`,
  ...failures,
].join('\n');
writeFileSync(join(OUT, 'capture-report.txt'), `${report}\n`);
console.log(report);
process.exit(0);
