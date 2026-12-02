#!/usr/bin/env node
// Bundle budget check (CI and local): fails when a page loads more JavaScript than allowed.
//
//   login page, initial load   <= 125 KB gzip   every chunk the entry reaches by STATIC imports
//   any route                  <= 150 KB gzip   the route chunk plus the static chunks it needs
//                                               that the login page has not already loaded
//   any single chunk file      <= 150 KB gzip
//
// The graph comes from Vite's manifest (dist/.vite/manifest.json): `imports` are static (loaded
// before the page runs), `dynamicImports` are lazy (loaded on demand: route chunks and the form
// validation chunk). The login number is reported twice: the initial load and "after the first
// form interaction" (initial + the lazily loaded validation chunk).
//
// Usage: node scripts/check-bundle-size.mjs [--json] (run `pnpm build` first)

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist');
const LOGIN_BUDGET_KB = Number(process.env.LOGIN_BUDGET_KB ?? 125);
const ROUTE_BUDGET_KB = Number(process.env.ROUTE_BUDGET_KB ?? 150);
const json = process.argv.includes('--json');

const manifestPath = join(DIST, '.vite', 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error('dist/.vite/manifest.json not found: run "pnpm build" first');
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const gzCache = new Map();
const gz = (file) => {
  if (!gzCache.has(file)) {
    gzCache.set(file, gzipSync(readFileSync(join(DIST, file)), { level: 9 }).length);
  }
  return gzCache.get(file);
};
const kb = (bytes) => bytes / 1024;

/** All chunk keys reachable from `key` through static imports (including `key`). */
function staticGraph(key, seen = new Set()) {
  if (seen.has(key)) return seen;
  seen.add(key);
  for (const dep of manifest[key]?.imports ?? []) staticGraph(dep, seen);
  return seen;
}
const filesOf = (keys) => [...keys].map((k) => manifest[k].file).filter((f) => f.endsWith('.js'));
const total = (files) => files.reduce((sum, f) => sum + gz(f), 0);

const entryKey = Object.keys(manifest).find((k) => manifest[k].isEntry);
if (!entryKey) throw new Error('no entry chunk in the manifest');

// ---- login page: the entry and everything it imports statically
const loginKeys = staticGraph(entryKey);
const loginFiles = filesOf(loginKeys);
const loginBytes = total(loginFiles);

// ---- lazy chunks: routes and the validation chunk
const lazyKeys = new Set();
for (const k of loginKeys) for (const d of manifest[k].dynamicImports ?? []) lazyKeys.add(d);
const results = [];
for (const key of lazyKeys) {
  const own = staticGraph(key);
  const needed = filesOf(own).filter((f) => !loginFiles.includes(f));
  results.push({ key, name: key.replace(/^src\//, ''), files: needed, bytes: total(needed) });
}
results.sort((a, b) => b.bytes - a.bytes);

const validation = results.find((r) => /auth\.validators/.test(r.key));
const loginAfterInteraction = loginBytes + (validation?.bytes ?? 0);

const failures = [];

// ---- the rich-text editor (Tiptap / ProseMirror) is its OWN chunk, reachable only from the course builder
//   1. no chunk except the builder (and its item dialog) may reach the editor chunk, statically OR lazily:
//      the sign-in, learner and administrator screens never load it, not even in the background;
//   2. the editor's libraries appear in no other chunk, and in nothing the login page loads;
//   3. the editor chunk fits the route budget on top of what the builder and the login page already loaded.
const editorKey = Object.keys(manifest).find((k) => /RichTextEditor\.tsx$/.test(k));
// the question bank edits the stem of a question with the same editor
const EDITOR_ALLOWED =
  /BuilderPage|ItemDialog|RichTextEditor|loadEditor|BankPage|QuestionDialog|AssignmentGradingPage|LearnerPanel/;
let editorReport = null;
if (!editorKey) {
  failures.push('the rich-text editor chunk (RichTextEditor.tsx) is not in the manifest');
} else {
  /**
   * Every chunk reachable from `key` through static AND dynamic imports, WITHOUT entering the builder: the
   * entry lazily imports every route (the builder included), so reachability must stop at the builder's door.
   * If any chunk can still reach the editor, something outside the builder imports it.
   */
  const BUILDER =
    /BuilderPage|ItemDialog|BankPage|QuestionDialog|AssignmentGradingPage|LearnerPanel/;
  const reachWithoutBuilder = (key, seen = new Set()) => {
    if (seen.has(key) || BUILDER.test(key)) return seen;
    seen.add(key);
    for (const d of [...(manifest[key]?.imports ?? []), ...(manifest[key]?.dynamicImports ?? [])]) {
      reachWithoutBuilder(d, seen);
    }
    return seen;
  };
  const offenders = Object.keys(manifest).filter(
    (k) => k !== editorKey && !EDITOR_ALLOWED.test(k) && reachWithoutBuilder(k).has(editorKey),
  );
  for (const k of offenders)
    failures.push(`${k} can load the rich-text editor chunk (only the builder may)`);
  const reachers = Object.keys(manifest).filter((k) => EDITOR_ALLOWED.test(k) && k !== editorKey);

  const editorStatic = staticGraph(editorKey);
  const markers = /prosemirror|@tiptap|tiptap/i;
  const editorFiles = new Set(filesOf(editorStatic));
  for (const f of new Set(allJsFiles())) {
    if (!markers.test(readFileSync(join(DIST, f), 'utf8').slice(0, 2_000_000))) continue;
    const shared = [...Object.entries(manifest)].filter(([, m]) => m.file === f).map(([k]) => k);
    const onlyEditor = editorFiles.has(f);
    if (!onlyEditor)
      failures.push(`editor library code found in ${f}, which is not part of the editor chunk`);
    if (loginFiles.includes(f))
      failures.push(`editor library code is in the login page load: ${f}`);
    void shared;
  }
  const editorOnly = filesOf(editorStatic).filter((f) => !loginFiles.includes(f));
  const editorBytes = total(editorOnly);
  if (kb(editorBytes) > ROUTE_BUDGET_KB) {
    failures.push(`editor chunk ${kb(editorBytes).toFixed(1)} KB > ${ROUTE_BUDGET_KB} KB`);
  }
  editorReport = {
    key: editorKey,
    kb: Number(kb(editorBytes).toFixed(1)),
    reachedBy: reachers.map((k) => k.replace(/^src\//, '')),
  };
}

// ---- the video player (hls.js) is its OWN chunk, reachable only from the video item page and the builder's preview
//   1. the only chunks that import it (lazily) are the "gates" below, and only the video item page and the
//      builder (item dialog) may load a gate: sign-in, administrator and every other page never get hls.js,
//      not even in the background;
//   2. hls.js code appears in no other chunk, and in nothing the login page loads;
//   3. the player chunk stays small (it is paid for on the first video of a visit).
const PLAYER_BUDGET_KB = Number(process.env.PLAYER_BUDGET_KB ?? 125);
const playerKey = Object.keys(manifest).find((k) => /VideoPlayer\.tsx$/.test(k));
const PLAYER_USERS =
  /ItemPage|BuilderPage|ItemDialog|VideoItemView|VideoField|video\.api|loadPlayer/;
let playerReport = null;
if (!playerKey) {
  failures.push('the video player chunk (VideoPlayer.tsx) is not in the manifest');
} else {
  // the chunks that contain the lazy import of the player
  const gates = Object.keys(manifest).filter((k) =>
    (manifest[k].dynamicImports ?? []).includes(playerKey),
  );
  if (gates.length === 0) failures.push('nothing imports the video player chunk');
  for (const k of Object.keys(manifest)) {
    if (k === playerKey || gates.includes(k) || PLAYER_USERS.test(k)) continue;
    // anything that statically loads a gate (or the player) gets hls.js on its first video
    if (gates.some((g) => staticGraph(k).has(g)) || staticGraph(k).has(playerKey)) {
      failures.push(`${k} loads the video player chunk (hls.js); only the video screens may`);
    }
  }
  for (const g of gates) {
    if (!PLAYER_USERS.test(g))
      failures.push(`${g} imports the video player chunk; only the video screens may`);
    if (staticGraph(entryKey).has(g)) failures.push(`the entry loads ${g}, which can load hls.js`);
  }
  const playerStatic = staticGraph(playerKey);
  const playerFiles = new Set(filesOf(playerStatic));
  for (const f of new Set(allJsFiles())) {
    if (!readFileSync(join(DIST, f), 'utf8').includes('#EXTM3U')) continue; // hls.js parses playlists
    if (!playerFiles.has(f))
      failures.push(`hls.js code found in ${f}, which is not part of the player chunk`);
    if (loginFiles.includes(f)) failures.push(`hls.js code is in the login page load: ${f}`);
  }
  const playerBytes = total(filesOf(playerStatic).filter((f) => !loginFiles.includes(f)));
  if (kb(playerBytes) > PLAYER_BUDGET_KB) {
    failures.push(`video player chunk ${kb(playerBytes).toFixed(1)} KB > ${PLAYER_BUDGET_KB} KB`);
  }
  playerReport = {
    key: playerKey,
    kb: Number(kb(playerBytes).toFixed(1)),
    reachedBy: Object.keys(manifest)
      .filter((k) => PLAYER_USERS.test(k) && k !== playerKey)
      .map((k) => k.replace(/^src\//, '')),
  };
}

function allJsFiles() {
  return Object.values(manifest)
    .map((m) => m.file)
    .filter((f) => f.endsWith('.js'));
}

if (kb(loginBytes) > LOGIN_BUDGET_KB) {
  failures.push(`login page initial load ${kb(loginBytes).toFixed(1)} KB > ${LOGIN_BUDGET_KB} KB`);
}
for (const r of results) {
  if (kb(r.bytes) > ROUTE_BUDGET_KB) {
    failures.push(`route chunk ${r.name} ${kb(r.bytes).toFixed(1)} KB > ${ROUTE_BUDGET_KB} KB`);
  }
}
const allJs = Object.values(manifest)
  .map((m) => m.file)
  .filter((f) => f.endsWith('.js'));
for (const f of new Set(allJs)) {
  if (kb(gz(f)) > ROUTE_BUDGET_KB)
    failures.push(`chunk ${f} ${kb(gz(f)).toFixed(1)} KB > ${ROUTE_BUDGET_KB} KB`);
}

const report = {
  loginInitialKb: Number(kb(loginBytes).toFixed(1)),
  loginAfterFirstInteractionKb: Number(kb(loginAfterInteraction).toFixed(1)),
  loginBudgetKb: LOGIN_BUDGET_KB,
  routeBudgetKb: ROUTE_BUDGET_KB,
  loginChunks: loginFiles.map((f) => ({ file: f, kb: Number(kb(gz(f)).toFixed(1)) })),
  routes: results.map((r) => ({ name: r.name, kb: Number(kb(r.bytes).toFixed(1)) })),
  editor: editorReport,
  player: playerReport,
  failures,
};

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `Login page, initial load:            ${report.loginInitialKb} KB gzip (budget ${LOGIN_BUDGET_KB})`,
  );
  for (const c of report.loginChunks) console.log(`    ${c.file.padEnd(48)} ${c.kb} KB`);
  console.log(
    `Login page after first interaction:  ${report.loginAfterFirstInteractionKb} KB gzip (validation chunk loaded)`,
  );
  console.log(
    `Lazy chunks (extra JS a route loads on top of the login page), budget ${ROUTE_BUDGET_KB} KB:`,
  );
  for (const r of report.routes) console.log(`    ${r.name.padEnd(52)} ${r.kb} KB`);
  if (report.player) {
    console.log(
      `Video player chunk (hls.js; own chunk, loaded by the video screens only): ${report.player.kb} KB gzip (budget ${PLAYER_BUDGET_KB}); reachable from: ${report.player.reachedBy.join(', ')}`,
    );
  }
  if (report.editor) {
    console.log(
      `Rich-text editor chunk (own chunk, loaded by the builder only): ${report.editor.kb} KB gzip; reachable from: ${report.editor.reachedBy.join(', ')}`,
    );
  }
}
// ---- the dashboard charts (hand-written SVG, step 12) are loaded only by the analytics pages
//   The learner's dashboard lives in the HOME page: it must stay light, so no file the login page or the home page loads
//   (statically) may contain the chart code. The chart code is found by its own text ("Show as table" is in ChartFrame); the
//   college / offering / platform dashboards are separate lazy routes, so only they carry it.
const CHART_MARKER = 'Show as table';
const chartFiles = [...new Set(allJsFiles())].filter((f) =>
  readFileSync(join(DIST, f), 'utf8').includes(CHART_MARKER),
);
let chartReport = null;
if (chartFiles.length === 0) {
  failures.push('the chart code (ChartFrame, "Show as table") is not in the build');
} else {
  const homeKey = Object.keys(manifest).find((k) => /dashboard\/DashboardPage\.tsx$/.test(k));
  const homeFiles = homeKey ? filesOf(staticGraph(homeKey)) : [];
  for (const f of chartFiles) {
    if (loginFiles.includes(f)) failures.push(`the login page loads chart code: ${f}`);
    if (homeFiles.includes(f))
      failures.push(`the home page (learner dashboard) loads chart code: ${f}`);
  }
  const homeOnly = total(homeFiles.filter((f) => !loginFiles.includes(f)));
  chartReport = { home: Number(kb(homeOnly).toFixed(1)), files: chartFiles };
}
if (!json && chartReport)
  console.log(
    `
Charts live in: ${chartReport.files.join(', ')}; the home page (with the learner dashboard) loads ${chartReport.home} KB gzip beyond the login page and no chart code`,
  );

// ---- two-step sign-in (step 14c): every MFA chunk is lazy. Nothing of it may be loaded with the entry (the login page has
//   almost no room left), and the QR library must not ride along in another chunk of the login load. The check has teeth only
//   while the chunks exist, so their absence fails it too.
const MFA_CHUNK = /(^|\/)(features\/mfa|shared\/mfa)\/|node_modules\/(\.pnpm\/)?qrcode-generator/;
const mfaKeys = Object.keys(manifest).filter((k) => MFA_CHUNK.test(k));
for (const needed of [
  'MfaChallengeStep',
  'EnrolPage',
  'SecurityPage',
  'MfaResetsPage',
  'stepUpDialog',
]) {
  if (!mfaKeys.some((k) => k.includes(needed)))
    failures.push(`the MFA chunk ${needed} is not a lazy chunk of its own in the manifest`);
}
for (const k of mfaKeys) {
  if (loginKeys.has(k)) failures.push(`${k} is statically reachable from the entry (MFA is lazy)`);
}
// A static import does not leave a chunk behind to find: it is inlined. So the words of the MFA screens are looked for too.
for (const f of loginFiles) {
  const code = readFileSync(join(DIST, f), 'utf8');
  for (const words of ['authenticator app', 'recovery code']) {
    if (code.toLowerCase().includes(words))
      failures.push(`the login page load contains MFA screen code ("${words}"): ${f}`);
  }
}
const QR_MARKER = 'bad rs block'; // a message of the QR encoder that survives minification
const qrFiles = [...new Set(allJsFiles())].filter((f) =>
  readFileSync(join(DIST, f), 'utf8').includes(QR_MARKER),
);
if (qrFiles.length === 0) failures.push('the QR encoder is not in the build');
for (const f of qrFiles) {
  if (loginFiles.includes(f)) failures.push(`the login page loads the QR encoder: ${f}`);
}
if (!json)
  console.log(
    `MFA: ${mfaKeys.length} lazy chunks, none in the login load; QR encoder in ${qrFiles.join(', ')}`,
  );

// ---- icons are Phosphor, imported one SVG at a time (shared/ui/icons.ts). lucide must not come back: neither as a dependency
//   (package.json files, the lockfile) nor as code in the build.
const ROOT = join(import.meta.dirname, '..', '..');
for (const f of [
  'package.json',
  'frontend/package.json',
  'backend/package.json',
  'pnpm-lock.yaml',
]) {
  if (/lucide/i.test(readFileSync(join(ROOT, f), 'utf8')))
    failures.push(`lucide is back: ${f} names it (icons come from shared/ui/icons.ts)`);
}
for (const f of new Set(allJsFiles())) {
  if (/lucide/i.test(readFileSync(join(DIST, f), 'utf8')))
    failures.push(`lucide code is in the build: ${f}`);
}

if (failures.length > 0) {
  console.error(`\nBUNDLE BUDGET EXCEEDED:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
if (!json) console.log('\nBundle budgets OK');
