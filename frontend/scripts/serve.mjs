#!/usr/bin/env node

// A small production-like web server for the built SPA (dist/). It is what a real gateway has to do:
//   - serve dist/ with gzip or brotli (text assets), long immutable caching for /assets/*, no caching
//     for index.html, and security headers (CSP, nosniff, frame-ancestors none);
//   - fall back to index.html for every other path (client-side routes such as /members);
//   - forward /api/* to the API UNCHANGED: no path rewrite and no Host rewrite (the API serves its
//     routes under /api, and resolves the college from Host and checks Origin against it). That is
//     also the load balancer rule documented in the README.
// Used by the E2E suite, Lighthouse and the screenshots (vite preview is not production-like: it does
// not compress).
//
// Usage: node scripts/serve.mjs --port 4173 --api http://127.0.0.1:3100

import { existsSync, readFileSync, statSync } from 'node:fs';
import { Agent, createServer, request as httpRequest } from 'node:http';
import { extname, join, normalize, relative } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { spaSecurityHeaders } from '@lms/backend/csp';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const PORT = Number(arg('port', '4173'));
const API = new URL(arg('api', 'http://127.0.0.1:3100'));
// --dist <dir>: serve another build (the service-worker E2E specs deploy a second build by starting a second server on the same port)
const DIST = arg('dist', join(import.meta.dirname, '..', 'dist'));
// The worker script and its control file are NEVER cached by anything between the origin and the browser: a stale sw.js hides a release, and a stale
// sw-control.json hides the kill switch. The production gateway must send the same header for these two paths (README "Production routing").
const NEVER_CACHED = new Set(['/sw.js', '/sw-control.json']);
/** The URL path of a file under DIST. */
const urlPathOf = (file) => `/${relative(DIST, file).replaceAll('\\', '/')}`;
const NEVER_CACHED_HEADER = 'no-cache, no-store, must-revalidate';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);

// ONE policy for everything that serves the SPA (backend/src/contracts/csp.ts): no 'unsafe-inline', no 'unsafe-eval', violations
// reported to /api/csp-report. The production gateway / CDN must send the same headers (README "Production routing").
// SERVE_OMIT_COOP=1 is set ONLY by `pnpm lighthouse` (COOP zeroes Lighthouse's scores); production and E2E always send it
const SECURITY = spaSecurityHeaders({ omitCoop: process.env.SERVE_OMIT_COOP === '1' });

/**
 * The pages that play video (the item page, the builder with its preview) send NO referrer: the playback link in
 * their requests is a credential and must not travel to anything they might link to or load.
 */
const PLAYS_VIDEO = /^\/offerings\/[^/]+\/(items\/[^/]+|build)\/?$/;

const cache = new Map(); // path -> { raw, gzip, br }
function load(path) {
  let entry = cache.get(path);
  const fresh = NEVER_CACHED.has(urlPathOf(path));
  if (!entry || fresh) {
    const raw = readFileSync(path);
    const ext = extname(path);
    entry = COMPRESSIBLE.has(ext)
      ? {
          raw,
          gzip: gzipSync(raw, { level: 9 }),
          br: brotliCompressSync(raw, {
            params: {
              [constants.BROTLI_PARAM_QUALITY]: 11,
              [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
            },
          }),
        }
      : { raw };
    if (!fresh) cache.set(path, entry);
  }
  return entry;
}

function serveFile(req, res, file) {
  const ext = extname(file);
  const isAsset = file.includes(`${join(DIST, 'assets')}`);
  const entry = load(file);
  const accept = String(req.headers['accept-encoding'] ?? '');
  const headers = {
    ...SECURITY,
    ...(req.url && PLAYS_VIDEO.test(new URL(req.url, 'http://localhost').pathname)
      ? { 'referrer-policy': 'no-referrer' }
      : {}),
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': NEVER_CACHED.has(urlPathOf(file))
      ? NEVER_CACHED_HEADER
      : isAsset
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    vary: 'accept-encoding',
  };
  let body = entry.raw;
  if (entry.br && accept.includes('br')) {
    body = entry.br;
    headers['content-encoding'] = 'br';
  } else if (entry.gzip && accept.includes('gzip')) {
    body = entry.gzip;
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// A fresh connection per request: the API closes idle keep-alive sockets after 5 s, and reusing one that
// was just closed answers the first request after a pause with ECONNRESET (a 502 here).
const upstreamAgent = new Agent({ keepAlive: false });

function proxy(req, res) {
  const upstream = httpRequest(
    {
      host: API.hostname,
      port: API.port,
      agent: upstreamAgent,
      method: req.method,
      path: req.url,
      headers: req.headers, // Host and Origin untouched, on purpose
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        error: { code: 'bad_gateway', message: 'API unreachable', requestId: 'gateway' },
      }),
    );
  });
  req.pipe(upstream);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return proxy(req, res);

  const requested = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (requested.startsWith(DIST) && existsSync(requested) && statSync(requested).isFile()) {
    return serveFile(req, res, requested);
  }
  // an asset that does not exist is a 404 (never the app shell: that would hide a stale deploy)
  if (url.pathname.startsWith('/assets/')) {
    res.writeHead(404, SECURITY);
    return res.end('not found');
  }
  return serveFile(req, res, join(DIST, 'index.html')); // client-side route
});
// Both loopback addresses: `*.localhost` resolves to ::1 on some machines (Node 22 on Windows answers IPv6 first) and to 127.0.0.1 on
// others, and a Node client (Playwright's request context) connects to whatever the name gives it. A host without IPv6 just skips ::1.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`serving dist/ on http://127.0.0.1:${PORT} (api: ${API.origin})`);
});
const v6 = createServer(server.listeners('request')[0]);
v6.on('error', () => {});
v6.listen(PORT, '::1');
