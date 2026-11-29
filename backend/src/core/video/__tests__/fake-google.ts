// A fake of the few Google endpoints the video provider calls (Cloud Storage JSON API, resumable upload sessions, Transcoder API),
// behind the `fetch` signature. Objects live in a map; a resumable session keeps whole 256 KiB blocks of a chunk that is not the last.

const BLOCK = 262_144;

/** the parts of a Transcoder job the tests look at */
interface JobBody {
  config: {
    inputs: { uri: string }[];
    output: { uri: string };
    manifests: { muxStreams: string[] }[];
    muxStreams: { key: string }[];
    elementaryStreams: { videoStream?: { h264: Record<string, unknown> } }[];
  };
}

interface Session {
  key: string;
  total: number;
  data: Buffer;
}

async function bytesOf(body: unknown): Promise<Buffer> {
  if (body === undefined || body === null) return Buffer.alloc(0);
  if (typeof body === 'string') return Buffer.from(body);
  if (body instanceof Uint8Array) return Buffer.from(body);
  const chunks: Buffer[] = [];
  for await (const c of body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

export function createFakeGoogle() {
  const objects = new Map<string, Buffer>();
  const sessions = new Map<string, Session>();
  const jobs: { name: string; body: JobBody; state: string }[] = [];
  const requests: { method: string; url: string; headers: Headers }[] = [];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const incomplete = (s: Session) =>
    new Response(null, {
      status: 308,
      headers: s.data.length > 0 ? { range: `bytes=0-${s.data.length - 1}` } : {},
    });

  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    requests.push({ method, url: url.href, headers });

    if (url.host === 'session.test') {
      const session = sessions.get(url.pathname);
      if (!session) return new Response(null, { status: 404 });
      const range = headers.get('content-range') ?? '';
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
      if (m) {
        const offset = Number(m[1]);
        const chunk = await bytesOf(init.body);
        let all = Buffer.concat([session.data.subarray(0, offset), chunk]);
        if (all.length < session.total) all = all.subarray(0, all.length - (all.length % BLOCK));
        session.data = all;
      }
      if (session.data.length >= session.total) {
        objects.set(session.key, session.data);
        return json({ size: String(session.data.length) });
      }
      return incomplete(session);
    }

    if (url.host === 'transcoder.googleapis.com') {
      if (method === 'POST') {
        const job = {
          name: `projects/p/locations/asia-south1/jobs/j${jobs.length + 1}`,
          body: JSON.parse(String(init.body)),
          state: 'RUNNING',
        };
        jobs.push(job);
        return json({ name: job.name, state: 'PENDING' });
      }
      const job = jobs.find((j) => url.pathname.endsWith(j.name));
      return job ? json({ name: job.name, state: job.state }) : new Response(null, { status: 404 });
    }

    if (url.pathname.startsWith('/upload/storage/v1/b/')) {
      const key = url.searchParams.get('name') ?? '';
      if (url.searchParams.get('uploadType') === 'resumable') {
        const path = `/s${sessions.size + 1}`;
        sessions.set(path, {
          key,
          total: Number(headers.get('x-upload-content-length')),
          data: Buffer.alloc(0),
        });
        return new Response(null, {
          status: 200,
          headers: { location: `https://session.test${path}` },
        });
      }
      objects.set(key, await bytesOf(init.body));
      return json({});
    }

    const m = /^\/storage\/v1\/b\/[^/]+\/o(?:\/([^/]+))?(?:\/copyTo\/b\/[^/]+\/o\/([^/]+))?$/.exec(
      url.pathname,
    );
    if (!m) return new Response(null, { status: 400 });
    if (!m[1]) {
      const prefix = url.searchParams.get('prefix') ?? '';
      return json({
        items: [...objects]
          .filter(([k]) => k.startsWith(prefix))
          .map(([name, v]) => ({ name, size: String(v.length) })),
      });
    }
    const key = decodeURIComponent(m[1]);
    const object = objects.get(key);
    if (m[2]) {
      if (!object) return new Response(null, { status: 404 });
      objects.set(decodeURIComponent(m[2]), object);
      return json({});
    }
    if (!object) return new Response(null, { status: 404 });
    if (method === 'DELETE') {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.get('alt') === 'media') {
      const range = /bytes=(\d+)-(\d+)/.exec(headers.get('range') ?? '');
      const part = range ? object.subarray(Number(range[1]), Number(range[2]) + 1) : object;
      return new Response(new Uint8Array(part), { status: range ? 206 : 200 });
    }
    return json({ size: String(object.length) });
  }) as typeof fetch;

  return {
    fetch: fetchFn,
    objects,
    jobs,
    requests,
    /** Finishes the newest job and writes what the Transcoder would have written. */
    finishJob(state: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED') {
      const job = jobs.at(-1);
      if (!job) throw new Error('no job');
      job.state = state;
      if (state !== 'SUCCEEDED') return;
      const prefix = job.body.config.output.uri.replace(/^gs:\/\/[^/]+\//, '');
      objects.set(`${prefix}master.m3u8`, Buffer.from('#EXTM3U'));
      for (const mux of job.body.config.muxStreams) {
        objects.set(`${prefix}${mux.key}0000000000.m4s`, Buffer.alloc(1000));
        objects.set(`${prefix}${mux.key}0000000001.m4s`, Buffer.alloc(500));
      }
      objects.set(`${prefix}poster0000000000.jpeg`, Buffer.from('jpeg'));
    },
  };
}
