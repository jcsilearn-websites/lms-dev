import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { contentDisposition } from './file-types';
import { createGcsApi, GCS_ORIGIN, type GcsApiOptions } from './gcs-api';
import { isStorageKey, TooLargeError } from './local';
import { type StorageProvider, StorageUnavailableError, type StoredObject } from './storage';

// The production storage driver: one private Cloud Storage bucket, the same keys as the local driver. The browser uploads and
// downloads with V4 signed URLs (signed through IAM signBlob: no key anywhere); the server reads, writes and deletes with the JSON
// API. A signed URL is a capability, like the local driver's: signature + expiry + limits, no session.
//
//   upload    PUT, `content-type` and `x-goog-content-length-range: 0,<max>` are SIGNED headers: another type or more bytes are
//             refused by Cloud Storage itself
//   download  GET with `response-content-type` and `response-content-disposition` signed into the query
//
// The bucket needs a CORS rule for the browser (infra/terraform/storage.tf) and the SPA's CSP must name the origin (contracts/csp.ts).

export interface GcsStorageOptions extends GcsApiOptions {
  bucket: string;
  ttlSeconds: number;
  now?: () => number;
}

const HOST = new URL(GCS_ORIGIN).host;
const ALGORITHM = 'GOOG4-RSA-SHA256';
const HEAD_BYTES = 8192;
const REMOVE_PARALLEL = 10;

/** RFC 3986 encoding, as the V4 signature wants it. */
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function createGcsStorage(opts: GcsStorageOptions): StorageProvider {
  const api = createGcsApi(opts);
  const { bucket, ttlSeconds } = opts;
  const now = opts.now ?? (() => Date.now());

  const checked = (key: string): string => {
    if (!isStorageKey(key)) throw new Error('invalid storage key');
    return key;
  };

  async function signedUrl(input: {
    method: 'GET' | 'PUT';
    key: string;
    headers: Record<string, string>;
    query: Record<string, string>;
    ttlSeconds?: number | undefined;
  }): Promise<{ url: string; expiresAt: Date }> {
    const life = Math.min(input.ttlSeconds ?? ttlSeconds, ttlSeconds);
    const email = await api.signerEmail();
    const at = Math.floor(now() / 1000) * 1000;
    const date = new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const scope = `${date.slice(0, 8)}/auto/storage/goog4_request`;
    const headers = { ...input.headers, host: HOST };
    const names = Object.keys(headers).sort();
    const signedHeaders = names.join(';');
    const query: Record<string, string> = {
      ...input.query,
      'X-Goog-Algorithm': ALGORITHM,
      'X-Goog-Credential': `${email}/${scope}`,
      'X-Goog-Date': date,
      'X-Goog-Expires': String(life),
      'X-Goog-SignedHeaders': signedHeaders,
    };
    const queryString = Object.keys(query)
      .sort()
      .map((k) => `${encode(k)}=${encode(query[k] as string)}`)
      .join('&');
    const path = `/${encode(bucket)}/${input.key.split('/').map(encode).join('/')}`;
    const canonical = [
      input.method,
      path,
      queryString,
      ...names.map((n) => `${n}:${(headers as Record<string, string>)[n]}`),
      '',
      signedHeaders,
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const toSign = [ALGORITHM, date, scope, createHash('sha256').update(canonical).digest('hex')];
    const signature = (await api.signBlob(email, toSign.join('\n'))).toString('hex');
    return {
      url: `${GCS_ORIGIN}${path}?${queryString}&X-Goog-Signature=${signature}`,
      expiresAt: new Date(at + life * 1000),
    };
  }

  /** the body of a download, cut off errors translated (the caller sees "storage unwell", not a TypeError) */
  async function* chunks(res: Response): AsyncGenerator<Buffer> {
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        yield Buffer.from(chunk);
      }
    } catch {
      throw new StorageUnavailableError('Cloud Storage object read failed');
    }
  }

  return {
    driver: 'gcs',

    async createUploadTarget({ key, contentType, maxBytes, ttlSeconds: asked }) {
      const headers = {
        'content-type': contentType,
        'x-goog-content-length-range': `0,${maxBytes}`,
      };
      const signed = await signedUrl({
        method: 'PUT',
        key: checked(key),
        headers,
        query: {},
        ttlSeconds: asked,
      });
      return { ...signed, method: 'PUT', headers };
    },

    async createDownloadTarget({ key, fileName, contentType, inline, ttlSeconds: asked }) {
      return signedUrl({
        ttlSeconds: asked,
        method: 'GET',
        key: checked(key),
        headers: {},
        query: {
          'response-content-disposition': contentDisposition(fileName, inline),
          'response-content-type': contentType,
        },
      });
    },

    async inspect(key): Promise<StoredObject | null> {
      const res = await api.download(bucket, checked(key));
      if (!res) return null;
      const hash = createHash('sha256');
      const head: Buffer[] = [];
      let size = 0;
      for await (const chunk of chunks(res)) {
        if (size < HEAD_BYTES) head.push(chunk.subarray(0, HEAD_BYTES - size));
        size += chunk.length;
        hash.update(chunk);
      }
      return { size, head: Buffer.concat(head), sha256: hash.digest('hex') };
    },

    async read(key) {
      const res = await api.download(bucket, checked(key));
      if (!res) return null;
      return {
        stream: Readable.from(chunks(res), { objectMode: false }),
        size: Number(res.headers.get('content-length')),
      };
    },

    async put(key, body, maxBytes): Promise<number> {
      checked(key);
      let size = 0;
      // what went wrong on OUR side of the upload: fetch would only report that the request failed
      let own: unknown;
      const counted = async function* () {
        try {
          for await (const chunk of body) {
            const bytes = Buffer.from(chunk as Buffer);
            size += bytes.length;
            if (size > maxBytes) throw new TooLargeError();
            yield bytes;
          }
        } catch (err) {
          own = err;
          throw err;
        }
      };
      try {
        await api.upload(bucket, key, counted(), { contentType: 'application/octet-stream' });
      } catch (err) {
        throw own ?? err;
      }
      return size;
    },

    async remove(keys): Promise<void> {
      const all = keys.map(checked);
      for (let i = 0; i < all.length; i += REMOVE_PARALLEL) {
        await Promise.all(all.slice(i, i + REMOVE_PARALLEL).map((k) => api.remove(bucket, k)));
      }
    },
  };
}
