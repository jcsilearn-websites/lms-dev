import type { Readable } from 'node:stream';
import { VideoUnavailableError } from '../provider';

// The few Google Cloud REST calls the video provider makes (Cloud Storage JSON API, Transcoder API), with plain fetch: no SDK.
// `fetch` and the token source are injected so the tests run against a fake. Credentials are the service account of the Cloud Run
// service (metadata server): there is no key file anywhere.
//
// Errors name the call and the status only: a URL here may carry an upload session, which is a capability and must not be logged.

export type FetchLike = typeof fetch;
export type TokenSource = () => Promise<string>;

const TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

/** Access tokens from the metadata server, reused until a minute before they expire. */
export function metadataTokenSource(
  fetchFn: FetchLike = fetch,
  now: () => number = Date.now,
): TokenSource {
  let cached: { token: string; until: number } | null = null;
  return async () => {
    if (cached && now() < cached.until) return cached.token;
    const res = await fetchFn(TOKEN_URL, { headers: { 'metadata-flavor': 'Google' } });
    if (!res.ok) throw new VideoUnavailableError(`no access token (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: body.access_token, until: now() + (body.expires_in - 60) * 1000 };
    return cached.token;
  };
}

const failed = (what: string, status: number) =>
  new VideoUnavailableError(`Google Cloud ${what} failed (${status})`);

export interface TranscoderJob {
  name: string;
  state: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'PROCESSING_STATE_UNSPECIFIED';
  error?: { code?: number; message?: string };
}

export function createGoogleApi(opts: { fetch?: FetchLike; token?: TokenSource }) {
  const fetchFn = opts.fetch ?? fetch;
  const token = opts.token ?? metadataTokenSource(fetchFn);
  const STORAGE = 'https://storage.googleapis.com';
  const TRANSCODER = 'https://transcoder.googleapis.com/v1';
  const enc = encodeURIComponent;
  const objectUrl = (bucket: string, key: string) =>
    `${STORAGE}/storage/v1/b/${enc(bucket)}/o/${enc(key)}`;

  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await token()}`);
    return fetchFn(url, { ...init, headers });
  }

  /** The bytes the upload session holds, from the `Range: bytes=0-N` of a 308 answer. */
  const persisted = (res: Response): number => {
    const m = /bytes=0-(\d+)/.exec(res.headers.get('range') ?? '');
    return m ? Number(m[1]) + 1 : 0;
  };

  return {
    /** The object's size; null when there is no such object. */
    async sizeOf(bucket: string, key: string): Promise<number | null> {
      const res = await call(`${objectUrl(bucket, key)}?fields=size`);
      if (res.status === 404) return null;
      if (!res.ok) throw failed('object lookup', res.status);
      return Number(((await res.json()) as { size: string }).size);
    },

    /** Bytes `start .. start+length-1` (fewer at the end of the object). */
    async readRange(bucket: string, key: string, start: number, length: number): Promise<Buffer> {
      const res = await call(`${objectUrl(bucket, key)}?alt=media`, {
        headers: { range: `bytes=${start}-${start + length - 1}` },
      });
      if (!res.ok) throw failed('object read', res.status);
      return Buffer.from(await res.arrayBuffer());
    },

    /** A small JSON object; null when there is no such object. */
    async readJson<T>(bucket: string, key: string): Promise<T | null> {
      const res = await call(`${objectUrl(bucket, key)}?alt=media`);
      if (res.status === 404) return null;
      if (!res.ok) throw failed('object read', res.status);
      return (await res.json()) as T;
    },

    async write(bucket: string, key: string, body: Buffer, contentType: string): Promise<void> {
      const url = `${STORAGE}/upload/storage/v1/b/${enc(bucket)}/o?uploadType=media&name=${enc(key)}`;
      const res = await call(url, {
        method: 'POST',
        headers: { 'content-type': contentType },
        body: new Uint8Array(body),
      });
      if (!res.ok) throw failed('object write', res.status);
    },

    async list(bucket: string, prefix: string): Promise<{ name: string; size: number }[]> {
      const items: { name: string; size: number }[] = [];
      let page = '';
      do {
        const url = `${STORAGE}/storage/v1/b/${enc(bucket)}/o?prefix=${enc(prefix)}&fields=items(name,size),nextPageToken${page ? `&pageToken=${enc(page)}` : ''}`;
        const res = await call(url);
        if (!res.ok) throw failed('object list', res.status);
        const body = (await res.json()) as {
          items?: { name: string; size: string }[];
          nextPageToken?: string;
        };
        for (const i of body.items ?? []) items.push({ name: i.name, size: Number(i.size) });
        page = body.nextPageToken ?? '';
      } while (page);
      return items;
    },

    /** A missing object is not an error. */
    async remove(bucket: string, key: string): Promise<void> {
      const res = await call(objectUrl(bucket, key), { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw failed('object delete', res.status);
    },

    async copy(bucket: string, from: string, to: string): Promise<void> {
      const res = await call(`${objectUrl(bucket, from)}/copyTo/b/${enc(bucket)}/o/${enc(to)}`, {
        method: 'POST',
      });
      if (!res.ok) throw failed('object copy', res.status);
    },

    /** Starts a resumable upload of exactly `size` bytes; returns the session URI. */
    async startUpload(bucket: string, key: string, size: number): Promise<string> {
      const url = `${STORAGE}/upload/storage/v1/b/${enc(bucket)}/o?uploadType=resumable&name=${enc(key)}`;
      const res = await call(url, {
        method: 'POST',
        headers: {
          'x-upload-content-length': String(size),
          'x-upload-content-type': 'application/octet-stream',
        },
      });
      const session = res.headers.get('location');
      if (!res.ok || !session) throw failed('upload start', res.status);
      return session;
    },

    /**
     * Sends `length` bytes at `offset` of an upload of `total` bytes. Returns how many bytes of the object are stored afterwards
     * (Cloud Storage keeps whole 256 KiB blocks of a chunk that is not the last one).
     */
    async putChunk(
      session: string,
      chunk: { offset: number; length: number; total: number; body: Readable },
    ): Promise<number> {
      const res = await fetchFn(session, {
        method: 'PUT',
        redirect: 'manual',
        headers: {
          'content-length': String(chunk.length),
          'content-range': `bytes ${chunk.offset}-${chunk.offset + chunk.length - 1}/${chunk.total}`,
        },
        body: chunk.body as unknown as ReadableStream,
        // required by fetch for a streamed request body
        duplex: 'half',
      } as RequestInit);
      if (res.status === 308) return persisted(res);
      if (res.ok) return chunk.total;
      throw failed('chunk upload', res.status);
    },

    /** How many bytes an open session holds (`total` when it is complete). */
    async uploadStatus(session: string, total: number): Promise<number> {
      const res = await fetchFn(session, {
        method: 'PUT',
        redirect: 'manual',
        headers: { 'content-length': '0', 'content-range': `bytes */${total}` },
      });
      if (res.status === 308) return persisted(res);
      if (res.ok) return total;
      // an expired or cancelled session holds nothing: the upload starts again
      if (res.status === 404 || res.status === 410) return 0;
      throw failed('upload status', res.status);
    },

    async createTranscoderJob(
      project: string,
      region: string,
      job: Record<string, unknown>,
    ): Promise<TranscoderJob> {
      const res = await call(`${TRANSCODER}/projects/${project}/locations/${region}/jobs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(job),
      });
      // 400 = Google refuses the job itself (an input it cannot take): the caller decides what that means
      if (res.status === 400) return { name: '', state: 'FAILED', error: { code: 400 } };
      if (!res.ok) throw failed('transcoder job creation', res.status);
      return (await res.json()) as TranscoderJob;
    },

    async getTranscoderJob(name: string): Promise<TranscoderJob> {
      const res = await call(`${TRANSCODER}/${name}`);
      if (!res.ok) throw failed('transcoder job lookup', res.status);
      return (await res.json()) as TranscoderJob;
    },
  };
}
export type GoogleApi = ReturnType<typeof createGoogleApi>;
