import { createHash, createSign, createVerify, generateKeyPairSync } from 'node:crypto';

// An in-memory Cloud Storage behind the `fetch` signature: the JSON API calls of the drivers, IAM signBlob, the metadata server and
// the XML API as a browser uses it with a V4 signed URL (the signature is rebuilt from the request HERE and checked with the public
// key; signed headers, expiry and x-goog-content-length-range are enforced). Roles stand for the IAM grants of infra/terraform:
// `app` (objectAdmin), `creator` (objectCreator) and `viewer` (objectViewer). A bucket with a retention policy refuses to delete or
// replace an object. The real-bucket test (gcs.real.unit.test.ts) is what checks that Google behaves like this.

export type FakeRole = 'app' | 'creator' | 'viewer';
export const FAKE_ACCOUNT = 'lms-api@fake-project.iam.gserviceaccount.com';

interface Stored {
  data: Buffer;
  contentType: string;
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

async function bytesOf(body: unknown): Promise<Buffer> {
  if (body === undefined || body === null) return Buffer.alloc(0);
  if (typeof body === 'string') return Buffer.from(body);
  if (body instanceof Uint8Array) return Buffer.from(body);
  const chunks: Buffer[] = [];
  for await (const c of body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

export function createFakeGcs(opts: { now?: () => number; retention?: string[] } = {}) {
  const now = opts.now ?? (() => Date.now());
  const retained = new Set(opts.retention ?? []);
  const objects = new Map<string, Stored>();
  const log: { method: string; url: string }[] = [];
  const state = { down: false, role: 'app' as FakeRole };

  const id = (bucket: string, key: string) => `${bucket}/${key}`;
  const status = (code: number) => new Response(null, { status: code });
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

  /** A request a browser makes with a signed URL. */
  async function signed(url: URL, method: string, headers: Headers, body: unknown) {
    const query = url.search
      .slice(1)
      .split('&')
      .filter((p) => !p.startsWith('X-Goog-Signature='))
      .sort()
      .join('&');
    const q = url.searchParams;
    const names = (q.get('X-Goog-SignedHeaders') ?? '').split(';');
    const date = q.get('X-Goog-Date') ?? '';
    const scope = (q.get('X-Goog-Credential') ?? '').split('/').slice(1).join('/');
    const canonical = [
      method,
      url.pathname,
      query,
      ...names.map((n) => `${n}:${n === 'host' ? url.host : (headers.get(n) ?? '')}`),
      '',
      names.join(';'),
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const toSign = [
      'GOOG4-RSA-SHA256',
      date,
      scope,
      createHash('sha256').update(canonical).digest('hex'),
    ].join('\n');
    const signature = Buffer.from(q.get('X-Goog-Signature') ?? '', 'hex');
    if (!createVerify('RSA-SHA256').update(toSign).verify(publicKey, signature)) return status(403);
    const issued = Date.parse(
      date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'),
    );
    if (now() > issued + Number(q.get('X-Goog-Expires')) * 1000) return status(400);
    const [, bucket = '', ...rest] = url.pathname.split('/').map(decodeURIComponent);
    const key = id(bucket, rest.join('/'));
    if (method === 'PUT') {
      const data = await bytesOf(body);
      const range = headers.get('x-goog-content-length-range');
      if (range) {
        const [min = 0, max = 0] = range.split(',').map(Number);
        if (data.length < min || data.length > max) return status(400);
      }
      objects.set(key, { data, contentType: headers.get('content-type') ?? '' });
      return status(200);
    }
    const object = objects.get(key);
    if (!object) return status(404);
    return new Response(new Uint8Array(object.data), {
      headers: {
        'content-type': q.get('response-content-type') ?? object.contentType,
        'content-disposition': q.get('response-content-disposition') ?? '',
        'content-length': String(object.data.length),
      },
    });
  }

  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    log.push({ method, url: url.href });
    if (state.down) throw new TypeError('fetch failed');

    if (url.host === 'metadata.google.internal') {
      if (url.pathname.endsWith('/email')) return new Response(FAKE_ACCOUNT);
      return json({ access_token: state.role, expires_in: 3600 });
    }
    if (url.host === 'iamcredentials.googleapis.com') {
      const { payload } = JSON.parse(String(init.body)) as { payload: string };
      const signature = createSign('RSA-SHA256')
        .update(Buffer.from(payload, 'base64'))
        .sign(privateKey);
      return json({ signedBlob: signature.toString('base64') });
    }
    if (url.host !== 'storage.googleapis.com') return status(404);
    if (url.searchParams.has('X-Goog-Signature')) return signed(url, method, headers, init.body);

    const role = (headers.get('authorization') ?? '').replace('Bearer ', '') as FakeRole;
    if (!['app', 'creator', 'viewer'].includes(role)) return status(401);

    const upload = /^\/upload\/storage\/v1\/b\/([^/]+)\/o$/.exec(url.pathname);
    if (upload) {
      if (role === 'viewer') return status(403);
      const bucket = decodeURIComponent(upload[1] as string);
      const key = id(bucket, url.searchParams.get('name') ?? '');
      // an upload that breaks off in the middle throws here: nothing is stored
      const data = await bytesOf(init.body);
      if (objects.has(key)) {
        if (url.searchParams.get('ifGenerationMatch') === '0') return status(412);
        if (role === 'creator' || retained.has(bucket)) return status(403);
      }
      objects.set(key, { data, contentType: headers.get('content-type') ?? '' });
      return json({ size: String(data.length) });
    }

    const m = /^\/storage\/v1\/b\/([^/]+)\/o(?:\/([^/]+))?$/.exec(url.pathname);
    if (!m) return status(400);
    const bucket = decodeURIComponent(m[1] as string);
    if (!m[2]) {
      if (role === 'creator') return status(403);
      const prefix = id(bucket, url.searchParams.get('prefix') ?? '');
      return json({
        items: [...objects.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((k) => ({ name: k.slice(bucket.length + 1) })),
      });
    }
    const key = id(bucket, decodeURIComponent(m[2]));
    const object = objects.get(key);
    if (method === 'DELETE') {
      if (role !== 'app' || retained.has(bucket)) return status(403);
      return status(objects.delete(key) ? 204 : 404);
    }
    if (role === 'creator') return status(403);
    if (!object) return status(404);
    return new Response(new Uint8Array(object.data), {
      headers: { 'content-length': String(object.data.length) },
    });
  }) as typeof fetch;

  return { fetch: fetchFn, objects, log, state };
}
export type FakeGcs = ReturnType<typeof createFakeGcs>;
