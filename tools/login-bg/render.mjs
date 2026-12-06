// DEV-ONLY: renders the sign-in background offline. See README.md.
//   node render.mjs --preview [t1,t2,...] [--width 960]   writes preview-<t>.png
//   node render.mjs --out <dir> [--fps 24] [--width 1920]  renders every frame, encodes webm / mp4 / posters into <dir>

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.join(here, '../../frontend/node_modules/@playwright/test/package.json'),
);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i < 0 ? d : args[i + 1];
};
const has = (n) => args.includes(`--${n}`);
const WIDTH = Number(flag('width', 1920));
const HEIGHT = Math.round((WIDTH * 9) / 16);
const FPS = Number(flag('fps', 24));

const types = { '.js': 'text/javascript', '.html': 'text/html', '.mjs': 'text/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(
    here,
    decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'),
  );
  if (!p.startsWith(here) || !fs.existsSync(p)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch({
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[page]', m.text());
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
const LOOP = await page.evaluate(() => window.LOOP);

const shot = async (t) => {
  await page.evaluate((t) => window.renderFrame(t), t);
  return Buffer.from((await page.evaluate(() => window.frameData())).split(',')[1], 'base64');
};

if (has('preview')) {
  const list = (
    flag('preview', '') && !flag('preview', '').startsWith('--')
      ? flag('preview', '')
      : '0.3,1.0,1.6,2.2'
  )
    .split(',')
    .map(Number);
  for (const t of list) {
    fs.writeFileSync(path.join(here, `preview-${t}.png`), await shot(t));
    console.log('wrote preview', t);
  }
} else {
  const out = path.resolve(flag('out', path.join(here, 'out')));
  fs.mkdirSync(out, { recursive: true });
  const frames = path.join(out, 'frames');
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames);
  const n = Math.round(LOOP * FPS);
  for (let i = 0; i < n; i++) {
    fs.writeFileSync(path.join(frames, `f${String(i).padStart(4, '0')}.png`), await shot(i / FPS));
    if (i % 24 === 0) console.log(`frame ${i}/${n}`);
  }
  console.log('frames done');
}
await browser.close();
server.close();
