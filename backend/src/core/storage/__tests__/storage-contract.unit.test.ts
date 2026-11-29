import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStorageController } from '../../../modules/files/files.controller';
import { newId } from '../../uuid';
import { createGcsStorage } from '../gcs';
import { guardStorage } from '../guard';
import { createLocalStorage, type LocalStorage } from '../local';
import { StorageUnavailableError, storageKey } from '../storage';
import { createFakeGcs } from './fake-gcs';
import { gcsHarness, type StorageHarness, storageContract } from './storage-contract';

// The same contract for both drivers. The local driver's signed URLs are served by its controller: that is what "the browser" talks to.

let dir: string;
let local: LocalStorage;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'lms-contract-'));
  local = createLocalStorage({
    dir,
    secret: 'unit-test-secret-0123456789abcdef-0123',
    ttlSeconds: 60,
  });
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function localHarness(): StorageHarness {
  const controller = createStorageController({ storage: local });
  const tokenOf = (url: string) => url.split('/').pop() as string;
  async function serve(run: (reply: never) => Promise<unknown>) {
    const headers: Record<string, string> = {};
    let status = 200;
    let sent: unknown;
    const reply = {
      code(c: number) {
        status = c;
        return reply;
      },
      header(name: string, value: string) {
        headers[name] = value;
        return reply;
      },
      send(body?: unknown) {
        sent = body;
        return reply;
      },
    };
    try {
      await run(reply as never);
    } catch (err) {
      status = (err as { statusCode?: number }).statusCode ?? 500;
    }
    return { status, headers, sent };
  }
  const request = (token: string, key: string, extra: object = {}) =>
    ({ params: { token }, tenant: { id: key.split('/')[0] }, headers: {}, ...extra }) as never;
  return {
    storage: local,
    async upload(t, body, headers = {}, key = '') {
      const all = { ...t.headers, 'content-length': String(body.length), ...headers };
      const r = await serve((reply) =>
        controller.upload(
          request(tokenOf(t.url), key, { headers: all, body: Readable.from([body]) }),
          reply,
        ),
      );
      return r.status;
    },
    async download(t, key) {
      const r = await serve((reply) => controller.download(request(tokenOf(t.url), key), reply));
      const chunks: Buffer[] = [];
      if (r.status === 200) {
        for await (const c of r.sent as Readable) chunks.push(c as Buffer);
      }
      return {
        status: r.status,
        body: Buffer.concat(chunks),
        type: r.headers['content-type'] ?? null,
        disposition: r.headers['content-disposition'] ?? null,
      };
    },
    tamper: (url) => `${url.slice(0, -4)}${url.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`,
  };
}

const fake = createFakeGcs();
const gcs = createGcsStorage({ bucket: 'lms-files', ttlSeconds: 60, fetch: fake.fetch });

storageContract('local driver', () => localHarness());
storageContract('gcs driver on the in-memory fake', () => gcsHarness(gcs, fake.fetch));

describe('the gcs driver', () => {
  const key = storageKey(newId(), newId());
  const upload = { key, contentType: 'image/png', maxBytes: 1234 };

  it('signs a V4 URL as its own service account, with the type and the size limit as signed headers', async () => {
    const at = Date.parse('2026-11-18T09:00:00.500Z');
    const f = createFakeGcs({ now: () => at });
    const s = createGcsStorage({
      bucket: 'lms-files',
      ttlSeconds: 300,
      fetch: f.fetch,
      now: () => at,
    });
    const t = await s.createUploadTarget(upload);
    const url = new URL(t.url);
    expect(url.origin).toBe('https://storage.googleapis.com');
    expect(url.pathname).toBe(`/lms-files/${key}`);
    expect(url.searchParams.get('X-Goog-Algorithm')).toBe('GOOG4-RSA-SHA256');
    expect(url.searchParams.get('X-Goog-Credential')).toBe(
      'lms-api@fake-project.iam.gserviceaccount.com/20261118/auto/storage/goog4_request',
    );
    expect(url.searchParams.get('X-Goog-Date')).toBe('20261118T090000Z');
    expect(url.searchParams.get('X-Goog-Expires')).toBe('300');
    expect(url.searchParams.get('X-Goog-SignedHeaders')).toBe(
      'content-type;host;x-goog-content-length-range',
    );
    expect(t.headers).toEqual({
      'content-type': 'image/png',
      'x-goog-content-length-range': '0,1234',
    });
    expect(t.expiresAt.toISOString()).toBe('2026-11-18T09:05:00.000Z');
  });

  it('a link stops working when it expires', async () => {
    let at = Date.parse('2026-11-18T09:00:00Z');
    const f = createFakeGcs({ now: () => at });
    const s = createGcsStorage({ bucket: 'b', ttlSeconds: 60, fetch: f.fetch, now: () => at });
    await s.put(key, Readable.from([Buffer.from('x')]), 10);
    const d = await s.createDownloadTarget({
      key,
      fileName: 'a',
      contentType: 'a/b',
      inline: false,
    });
    expect((await f.fetch(d.url)).status).toBe(200);
    at += 61_000;
    expect((await f.fetch(d.url)).status).toBeGreaterThanOrEqual(400);
  });

  it('an unreachable or refusing Cloud Storage is "storage unavailable" (a 503 upstream), never "the file is missing"', async () => {
    const f = createFakeGcs();
    const s = guardStorage(createGcsStorage({ bucket: 'b', ttlSeconds: 60, fetch: f.fetch }), {
      timeoutMs: 5000,
    });
    f.state.down = true;
    for (const call of [
      () => s.inspect(key),
      () => s.read(key),
      () => s.remove([key]),
      async () => s.createUploadTarget(upload),
      () => s.put(key, Readable.from([Buffer.from('x')]), 10),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(StorageUnavailableError);
    }
    f.state.down = false;
    f.state.role = 'creator'; // no permission to read
    const denied = createGcsStorage({ bucket: 'b', ttlSeconds: 60, fetch: f.fetch });
    await expect(denied.inspect(key)).rejects.toBeInstanceOf(StorageUnavailableError);
  });

  it('an error names the call and the status, never the URL or the key', async () => {
    const f = createFakeGcs();
    f.state.role = 'viewer';
    const s = createGcsStorage({ bucket: 'b', ttlSeconds: 60, fetch: f.fetch });
    const err = await s.remove([key]).catch((e: Error) => e);
    expect(String(err)).toContain('object delete failed (403)');
    expect(String(err)).not.toContain(key);
  });
});
