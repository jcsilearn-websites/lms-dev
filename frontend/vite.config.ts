import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { serviceWorkerPlugin } from './vite-plugin-sw';

// The SPA and the API share ONE origin per college: <slug>.localhost:<port> for a tenant and
// admin.localhost:<port> for the platform area. Every API route lives under /api (the SPA owns the
// other paths: /members, /audit, ...), so the browser calls /api/... and the dev server forwards
// /api/* to the backend UNCHANGED. In production a load balancer sends /api/* to the API service and
// everything else to the SPA, also without any rewrite (see README "Production routing").
//
// Two settings below are load-bearing, do not "simplify" them:
//  - changeOrigin: false. Vite's proxy otherwise rewrites the Host header to the target. The backend
//    resolves the college from the Host header and the CSRF check compares Origin with Host, so a
//    rewritten Host means 404 (unknown college) or 403 csrf_rejected.
//  - the target is 127.0.0.1, not localhost. Node resolves "localhost" to IPv6 (::1) first, while the
//    API listens on IPv4, which fails with ECONNREFUSED.
// ONE id per build: the service worker's cache names and the error reports carry it. VITE_SERVICE_WORKER=off builds WITHOUT a worker (and emits the retiring
// one, which removes any installed worker): the way to ship if a worker ever misbehaves (docs/adr/0025-service-worker.md).
const buildId = process.env.BUILD_ID ?? Date.now().toString(36);
const retireWorker = process.env.VITE_SERVICE_WORKER === 'off';
const apiTarget = process.env.VITE_DEV_API_TARGET ?? 'http://127.0.0.1:3000';

const proxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: false,
  },
};

// *.localhost resolves to the loopback address in browsers; vite must accept those Host headers.
const allowedHosts = ['.localhost'];

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerPlugin({ buildId, retire: retireWorker })],
  define: {
    __APP_BUILD__: JSON.stringify(buildId),
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, allowedHosts, proxy },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, allowedHosts, proxy },
  // the manifest lets scripts/check-bundle-size.mjs follow the real import graph of each page
  build: {
    sourcemap: false,
    target: 'es2023',
    manifest: true,
    // a font is never inlined as a data: URL (the CSP says font-src 'self'; the small Rupee faces are under the default limit)
    assetsInlineLimit: (file: string) => (file.endsWith('.woff2') ? false : undefined),
    // The shared contracts only DECLARE schemas and types. Saying so lets the bundler leave out the files a page does not use; otherwise every
    // schema file of the barrel (also those of areas with no screen yet) is shipped to whoever imports one schema.
    rolldownOptions: {
      // Everything the first load needs anyway goes into one file. Left alone it was 17 files, most under 3 KB: on a slow connection
      // (HTTP/1.1, 6 at a time) that queue cost every page about half a second of its largest paint (docs/benchmarks.md).
      output: {
        codeSplitting: {
          groups: [
            { name: 'core', tags: ['$initial'], priority: 2 },
            {
              // the API calls and small UI pieces several signed-in pages share: one file instead of a queue of 1 KB ones
              name: 'common',
              test: /[/]src[/](shared[/](ui|utils|richtext)[/]|features[/][a-z-]+[/][a-zA-Z.-]+\.api\.ts$)/,
              minShareCount: 2,
              priority: 1,
            },
          ],
        },
      },
      treeshake: {
        moduleSideEffects: [{ test: /[/]backend[/]src[/]contracts[/]/, sideEffects: false }],
      },
    },
  },
  test: {
    environment: 'jsdom',
    // the default page is a COLLEGE's (the bare `localhost` is the common sign-in host, docs/adr/0027-common-login.md); a file picks another with the
    // `@vitest-environment-options` pragma (platform.test.tsx: admin.localhost, common-login.test.tsx: localhost)
    environmentOptions: { jsdom: { url: 'http://alpha.localhost:3000/' } },
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
