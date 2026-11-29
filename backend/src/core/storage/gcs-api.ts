import { StorageUnavailableError } from './storage';

// The Cloud Storage and IAM Credentials calls of the `gcs` storage driver and the `gcs` erasure ledger, with plain fetch (no SDK).
// Credentials are the service account of the Cloud Run service (metadata server): there is no key file and no HMAC key anywhere.
// `fetch`, the token and the account e-mail can be injected (tests, and the real-bucket test run from a laptop or Cloud Shell).
//
// Every failure is a StorageUnavailableError that names the call and the status only: a URL here may be a capability.

export interface GcsApiOptions {
  /** default: the global fetch, looked up at call time */
  fetch?: typeof fetch;
  /** default: the metadata server's token of the service account, reused until a minute before it expires */
  token?: () => Promise<string>;
  /** the service account that signs URLs; default: asked from the metadata server */
  signer?: string;
  /** deadline of one call whose body is small (streams have none of their own) */
  timeoutMs?: number;
}

export const GCS_ORIGIN = 'https://storage.googleapis.com';
const METADATA = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts';
const IAM = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts';

const failed = (what: string, status?: number) =>
  new StorageUnavailableError(`Cloud Storage ${what} failed${status ? ` (${status})` : ''}`);

export function createGcsApi(opts: GcsApiOptions = {}) {
  const fetchFn: typeof fetch = (input, init) => (opts.fetch ?? fetch)(input, init);
  const deadline = () => AbortSignal.timeout(opts.timeoutMs ?? 30_000);
  const enc = encodeURIComponent;
  const objectUrl = (bucket: string, key: string) =>
    `${GCS_ORIGIN}/storage/v1/b/${enc(bucket)}/o/${enc(key)}`;

  /** a network failure (DNS, reset, deadline) is "the storage is unwell", never a bug of the request */
  async function send(what: string, url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, init);
    } catch {
      throw failed(what);
    }
  }

  let cached: { token: string; until: number } | null = null;
  async function metadataToken(): Promise<string> {
    if (cached && Date.now() < cached.until) return cached.token;
    const res = await send('access token', `${METADATA}/default/token`, {
      headers: { 'metadata-flavor': 'Google' },
      signal: deadline(),
    });
    if (!res.ok) throw failed('access token', res.status);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
    return cached.token;
  }
  const token = opts.token ?? metadataToken;

  async function call(what: string, url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await token()}`);
    return send(what, url, { ...init, headers });
  }

  let email: string | null = opts.signer ?? null;

  return {
    /** The e-mail of the account whose signature the URLs carry. */
    async signerEmail(): Promise<string> {
      if (email) return email;
      const res = await send('account lookup', `${METADATA}/default/email`, {
        headers: { 'metadata-flavor': 'Google' },
        signal: deadline(),
      });
      if (!res.ok) throw failed('account lookup', res.status);
      email = (await res.text()).trim();
      return email;
    },

    /** RSA-SHA256 signature by the service account's Google-managed key (needs `iam.serviceAccounts.signBlob`). */
    async signBlob(account: string, data: string): Promise<Buffer> {
      const res = await call('signing', `${IAM}/${enc(account)}:signBlob`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ payload: Buffer.from(data).toString('base64') }),
        signal: deadline(),
      });
      if (!res.ok) throw failed('signing', res.status);
      return Buffer.from(((await res.json()) as { signedBlob: string }).signedBlob, 'base64');
    },

    /** The object's bytes; null when there is no such object. `signal`: only for small objects (it also cuts the body). */
    async download(bucket: string, key: string, signal?: AbortSignal): Promise<Response | null> {
      const res = await call('object read', `${objectUrl(bucket, key)}?alt=media`, {
        ...(signal ? { signal } : {}),
      });
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      if (!res.ok) throw failed('object read', res.status);
      return res;
    },

    /**
     * One upload request: the object exists only if all of it arrived. A Buffer is sent with its length, a stream chunked.
     * `createOnly`: refused when an object of this name already exists. Returns the stored size.
     */
    async upload(
      bucket: string,
      key: string,
      body: Buffer | AsyncIterable<Uint8Array>,
      input: { contentType: string; createOnly?: boolean; signal?: AbortSignal },
    ): Promise<number> {
      const guard = input.createOnly ? '&ifGenerationMatch=0' : '';
      const url = `${GCS_ORIGIN}/upload/storage/v1/b/${enc(bucket)}/o?uploadType=media&name=${enc(key)}${guard}`;
      const res = await call('object write', url, {
        method: 'POST',
        headers: { 'content-type': input.contentType },
        body: body as unknown as ReadableStream,
        ...(input.signal ? { signal: input.signal } : {}),
        // required by fetch for a streamed request body
        duplex: 'half',
      } as RequestInit);
      if (!res.ok) throw failed('object write', res.status);
      return Number(((await res.json()) as { size: string }).size);
    },

    /** A missing object is not an error. */
    async remove(bucket: string, key: string): Promise<void> {
      const res = await call('object delete', objectUrl(bucket, key), {
        method: 'DELETE',
        signal: deadline(),
      });
      await res.body?.cancel();
      if (!res.ok && res.status !== 404) throw failed('object delete', res.status);
    },

    /** Every object name below the prefix. */
    async list(bucket: string, prefix: string): Promise<string[]> {
      const names: string[] = [];
      let page = '';
      do {
        const url = `${GCS_ORIGIN}/storage/v1/b/${enc(bucket)}/o?prefix=${enc(prefix)}&fields=items(name),nextPageToken${page ? `&pageToken=${enc(page)}` : ''}`;
        const res = await call('object list', url, { signal: deadline() });
        if (!res.ok) throw failed('object list', res.status);
        const body = (await res.json()) as { items?: { name: string }[]; nextPageToken?: string };
        for (const item of body.items ?? []) names.push(item.name);
        page = body.nextPageToken ?? '';
      } while (page);
      return names;
    },

    deadline,
  };
}
export type GcsApi = ReturnType<typeof createGcsApi>;
