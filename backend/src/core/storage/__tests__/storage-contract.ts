import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { newId } from '../../uuid';
import {
  type DownloadTarget,
  type StorageProvider,
  storageKey,
  type UploadTarget,
} from '../storage';

// THE contract of a StorageProvider, run against the local driver, the gcs driver on an in-memory fake and (when asked) the gcs
// driver on a real bucket. The harness is "the browser": it PUTs and GETs the signed targets the way the SPA does.

export interface StorageHarness {
  storage: StorageProvider;
  /** PUT the bytes to the target with its headers (`headers` override them); the HTTP status */
  upload(
    target: UploadTarget,
    body: Buffer,
    headers?: Record<string, string>,
    key?: string,
  ): Promise<number>;
  download(
    target: DownloadTarget,
    key: string,
  ): Promise<{ status: number; body: Buffer; type: string | null; disposition: string | null }>;
  /** the same URL, changed by somebody who wants more than it grants */
  tamper(url: string): string;
}

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(20_000, 'x')]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const refused = (code: number) => code >= 400 && code < 500;

async function bytes(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.from(c as Buffer));
  return Buffer.concat(chunks);
}

export function storageContract(name: string, harness: () => StorageHarness, timeout = 10_000) {
  const tenant = newId();
  const made: string[] = [];
  const key = () => {
    const k = storageKey(tenant, newId());
    made.push(k);
    return k;
  };
  const target = (k: string, maxBytes = 100_000) =>
    harness().storage.createUploadTarget({ key: k, contentType: 'application/pdf', maxBytes });

  describe(`storage contract: ${name}`, { timeout }, () => {
    it('an upload to the signed URL is inspected (size, first bytes, SHA-256) and read back', async () => {
      const h = harness();
      const k = key();
      const t = await target(k);
      expect(t.method).toBe('PUT');
      expect(t.headers['content-type']).toBe('application/pdf');
      expect(t.expiresAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
      expect(await h.upload(t, PDF, {}, k)).toBeLessThan(300);
      const seen = await h.storage.inspect(k);
      expect(seen?.size).toBe(PDF.length);
      expect(seen?.sha256).toBe(sha(PDF));
      expect(seen?.head.equals(PDF.subarray(0, 8192))).toBe(true);
      const read = await h.storage.read(k);
      expect(read?.size).toBe(PDF.length);
      expect((await bytes(read?.stream as Readable)).equals(PDF)).toBe(true);
    });

    it('another content type or more bytes than allowed are refused, and nothing is stored', async () => {
      const h = harness();
      const k = key();
      const wrongType = await h.upload(await target(k), PDF, { 'content-type': 'text/html' }, k);
      expect(refused(wrongType)).toBe(true);
      const tooBig = await h.upload(await target(k, 100), PDF, {}, k);
      expect(refused(tooBig)).toBe(true);
      expect(await h.storage.inspect(k)).toBeNull();
    });

    it('a changed URL is refused', async () => {
      const h = harness();
      const k = key();
      const t = await target(k);
      expect(refused(await h.upload({ ...t, url: h.tamper(t.url) }, PDF, {}, k))).toBe(true);
      expect(await h.storage.inspect(k)).toBeNull();
    });

    it('a download link serves the bytes with the given type, name and disposition', async () => {
      const h = harness();
      const k = key();
      await h.storage.put(k, Readable.from([PDF]), 100_000);
      for (const inline of [true, false]) {
        const d = await h.storage.createDownloadTarget({
          key: k,
          fileName: 'Übung "1" (final).pdf',
          contentType: 'application/pdf',
          inline,
        });
        const got = await h.download(d, k);
        expect(got.status).toBe(200);
        expect(got.body.equals(PDF)).toBe(true);
        expect(got.type).toBe('application/pdf');
        expect(got.disposition).toMatch(inline ? /^inline;/ : /^attachment;/);
        expect(got.disposition).toContain("filename*=UTF-8''%C3%9Cbung");
        expect((await h.download({ ...d, url: h.tamper(d.url) }, k)).status).toBeGreaterThanOrEqual(
          400,
        );
      }
    });

    it('put stores a stream, replaces, answers the size and never stores more than maxBytes', async () => {
      const h = harness();
      const k = key();
      expect(await h.storage.put(k, Readable.from([PDF, PDF]), 100_000)).toBe(PDF.length * 2);
      expect(await h.storage.put(k, Readable.from([Buffer.from('second')]), 100)).toBe(6);
      expect((await h.storage.inspect(k))?.size).toBe(6);
      const other = key();
      await expect(h.storage.put(other, Readable.from([PDF]), 100)).rejects.toMatchObject({
        name: 'TooLargeError',
      });
      expect(await h.storage.inspect(other)).toBeNull();
    });

    it('a missing object is null (never an error); remove deletes and forgives what is not there', async () => {
      const h = harness();
      const k = key();
      expect(await h.storage.inspect(k)).toBeNull();
      expect(await h.storage.read(k)).toBeNull();
      await h.storage.put(k, Readable.from([PDF]), 100_000);
      await h.storage.remove([k, key()]);
      expect(await h.storage.inspect(k)).toBeNull();
      await h.storage.remove([k]);
    });

    it('only keys of the known shape are accepted', async () => {
      const h = harness();
      for (const bad of ['../x', `${tenant}/../${newId()}`, 'a/b', `${tenant}`]) {
        await expect(
          (async () =>
            h.storage.createUploadTarget({ key: bad, contentType: 'a/b', maxBytes: 1 }))(),
        ).rejects.toThrow(/invalid storage key/);
        await expect(h.storage.remove([bad])).rejects.toThrow(/invalid storage key/);
      }
    });

    it('cleans up', async () => {
      await harness().storage.remove(made);
    });
  });
}

/** The browser against a real or fake Cloud Storage. */
export function gcsHarness(storage: StorageProvider, fetchFn: typeof fetch): StorageHarness {
  return {
    storage,
    async upload(t, body, headers = {}) {
      const res = await fetchFn(t.url, {
        method: 'PUT',
        headers: { ...t.headers, ...headers },
        body: new Uint8Array(body),
      });
      await res.arrayBuffer();
      return res.status;
    },
    async download(t) {
      const res = await fetchFn(t.url);
      return {
        status: res.status,
        body: Buffer.from(await res.arrayBuffer()),
        type: res.headers.get('content-type'),
        disposition: res.headers.get('content-disposition'),
      };
    },
    // another object of the same bucket
    tamper: (url) => url.replace(/\/([0-9a-f]{8})-([^/?]+)\?/, '/00000000-$2?'),
  };
}
