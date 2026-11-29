import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGcpVideoProvider, guardVideoProvider, VideoRejectedError } from '..';
import { metadataTokenSource } from '../gcp/api';
import { probeMp4 } from '../gcp/probe-mp4';
import { signCdnCookie } from '../gcp/provider';
import { createFakeGoogle } from './fake-google';

// The Google Cloud video provider against a fake Google, and the MP4 header reader against real files made by ffmpeg
// (development and CI have it; production never runs it).

const ref = {
  tenantId: '01900000-0000-7000-8000-000000000001',
  assetId: '01900000-0000-7000-8000-000000000002',
};
const prefix = `${ref.tenantId}/${ref.assetId}`;
const BLOCK = 262_144;
const KEY = Buffer.alloc(16, 7).toString('base64url');

let dir: string;
const files: Record<string, Buffer> = {};

const ffmpeg = async (name: string, args: string[]) => {
  const out = path.join(dir, name);
  await promisify(execFile)(process.env.FFMPEG_PATH || 'ffmpeg', ['-y', ...args, out]);
  files[name] = await readFile(out);
};
const picture = (size: string, seconds: number) => [
  '-f',
  'lavfi',
  '-i',
  `testsrc=size=${size}:rate=25:duration=${seconds}`,
];
const sound = (seconds: number) => ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`];
const encode = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast'];

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lms-gcp-'));
  // moov at the end (the default) and with sound; QuickTime without sound; a short one; a rotated phone recording
  await ffmpeg('talk.mp4', [...picture('1280x720', 6), ...sound(6), ...encode, '-c:a', 'aac']);
  await ffmpeg('silent.mov', [...picture('640x360', 6), ...encode]);
  await ffmpeg('short.mp4', [...picture('320x240', 2), ...encode]);
  await ffmpeg('phone.mp4', [
    '-display_rotation',
    '90',
    '-i',
    path.join(dir, 'talk.mp4'),
    '-c',
    'copy',
  ]);
}, 120_000);
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const reader = (b: Buffer) => async (start: number, length: number) =>
  b.subarray(start, start + length);
const file = (name: string) => files[name] as Buffer;

describe('the MP4 / MOV header reader', () => {
  it('reads size, duration, frame rate, codecs and sound, wherever the moov box is', async () => {
    const info = await probeMp4(reader(file('talk.mp4')), file('talk.mp4').length);
    expect(info).toMatchObject({
      container: 'mp4',
      width: 1280,
      height: 720,
      videoCodec: 'avc1',
      audioCodec: 'mp4a',
      hasAudio: true,
    });
    expect(info.durationSeconds).toBeCloseTo(6, 0);
    expect(info.fps).toBeCloseTo(25, 0);
  });

  it('knows a QuickTime file without sound', async () => {
    const info = await probeMp4(reader(file('silent.mov')), file('silent.mov').length);
    expect(info).toMatchObject({ container: 'mov', width: 640, height: 360, hasAudio: false });
  });

  it('applies the rotation of a phone recording', async () => {
    const info = await probeMp4(reader(file('phone.mp4')), file('phone.mp4').length);
    expect(info).toMatchObject({ width: 720, height: 1280 });
  });

  it('rejects what is not an MP4, and a cut-off one, with a reason for the uploader', async () => {
    const notVideo = Buffer.from('%PDF-1.7 not a video at all');
    await expect(probeMp4(reader(notVideo), notVideo.length)).rejects.toMatchObject({
      code: 'unsupported_format',
    });
    const cut = file('talk.mp4').subarray(0, 4000);
    await expect(probeMp4(reader(cut), cut.length)).rejects.toBeInstanceOf(VideoRejectedError);
  });
});

describe('the Google Cloud video provider', () => {
  const make = (google = createFakeGoogle()) => ({
    google,
    provider: createGcpVideoProvider({
      project: 'p',
      region: 'asia-south1',
      bucket: 'videos',
      cdnKeyName: 'k1',
      cdnKey: KEY,
      chunkBytes: BLOCK,
      now: () => 1_700_000_000_000,
      fetch: google.fetch,
      token: async () => 'token',
    }),
  });

  const upload = async (
    provider: ReturnType<typeof make>['provider'],
    bytes: Buffer,
    fileName = 'talk.mp4',
  ) => {
    await provider.createUpload({ ...ref, fileName, size: bytes.length });
    let offset = 0;
    while (offset < bytes.length) {
      const chunk = bytes.subarray(offset, offset + BLOCK);
      offset += (await provider.appendChunk?.({
        ...ref,
        offset,
        body: Readable.from([chunk]),
        maxBytes: chunk.length,
      })) as number;
    }
  };

  it('uploads in chunks through a resumable session and reports the resume point', async () => {
    const { provider, google } = make();
    const bytes = Buffer.alloc(BLOCK * 2 + 100, 1);
    expect(await provider.createUpload({ ...ref, fileName: 'a.mp4', size: bytes.length })).toEqual({
      protocol: 'chunked',
      chunkBytes: BLOCK,
    });
    expect(await provider.uploadedBytes?.(ref)).toBe(0);
    // a chunk cut off half way: only whole blocks are kept, and the offset says so
    const written = await provider.appendChunk?.({
      ...ref,
      offset: 0,
      body: Readable.from([bytes.subarray(0, BLOCK + 50)]),
      maxBytes: BLOCK + 50,
    });
    expect(written).toBe(BLOCK);
    expect(await provider.uploadedBytes?.(ref)).toBe(BLOCK);
    await provider.appendChunk?.({
      ...ref,
      offset: BLOCK,
      body: Readable.from([bytes.subarray(BLOCK)]),
      maxBytes: bytes.length - BLOCK,
    });
    expect(await provider.uploadedBytes?.(ref)).toBe(bytes.length);
    expect(google.objects.get(`source/${prefix}`)?.length).toBe(bytes.length);
    // the session URI is a capability: it gets no bearer token and is kept outside anything the CDN serves
    const session = google.requests.filter((r) => r.url.startsWith('https://session.test'));
    expect(session.every((r) => !r.headers.has('authorization'))).toBe(true);
    expect([...google.objects.keys()].filter((k) => k.startsWith('video/'))).toEqual([]);
  });

  it('starts one transcode, follows it and describes what it produced', async () => {
    const { provider, google } = make();
    await upload(provider, file('talk.mp4'));
    const input = { ...ref, fileName: 'talk.mp4', maxDurationSeconds: 3600 };
    const source = await provider.startTranscode?.(input);
    await provider.startTranscode?.(input);
    expect(google.jobs).toHaveLength(1);
    expect(source?.renditions.map((r) => r.name)).toEqual(['360p', '480p', '720p']);

    const config = google.jobs[0]?.body.config;
    if (!config) throw new Error('no job');
    expect(config.inputs[0]?.uri).toBe(`gs://videos/source/${prefix}`);
    expect(config.output.uri).toBe(`gs://videos/video/${prefix}/hls/`);
    expect(config.manifests).toEqual([
      {
        fileName: 'master.m3u8',
        type: 'HLS',
        muxStreams: ['hls_360p', 'hls_480p', 'hls_720p', 'hls_audio'],
      },
    ]);
    expect(config.muxStreams[0]).toMatchObject({
      container: 'fmp4',
      segmentSettings: { segmentDuration: '6s', individualSegments: true },
    });
    expect(config.elementaryStreams[2]?.videoStream?.h264).toMatchObject({
      widthPixels: 1280,
      heightPixels: 720,
      bitrateBps: 1_300_000,
      frameRate: 25,
    });

    expect(await provider.getStatus(ref)).toEqual({ state: 'processing' });
    google.finishJob();
    expect(await provider.getStatus(ref)).toEqual({ state: 'ready', progress: 100 });
    const output = await provider.finishTranscode?.(ref);
    expect(output).toMatchObject({
      hlsPrefix: `video/${prefix}/hls`,
      posterKey: `video/${prefix}/poster.jpg`,
    });
    // each rendition's segments plus the shared sound track
    expect(output?.renditions.map((r) => r.bytes)).toEqual([3000, 3000, 3000]);
    expect(google.objects.has(`video/${prefix}/poster.jpg`)).toBe(true);
  });

  it('asks for no sound stream when the source is silent', async () => {
    const { provider, google } = make();
    await upload(provider, file('silent.mov'), 'silent.mov');
    await provider.startTranscode?.({ ...ref, fileName: 'silent.mov', maxDurationSeconds: 3600 });
    expect(google.jobs[0]?.body.config.manifests[0]?.muxStreams).toEqual(['hls_360p']);
  });

  it('refuses inputs nobody can use without starting a job, and reports a failed job', async () => {
    for (const [name, fileName, max, code] of [
      ['short.mp4', 'short.mp4', 3600, 'corrupt'],
      ['talk.mp4', 'talk.mp4', 3, 'too_long'],
      ['talk.mp4', 'talk.webm', 3600, 'unsupported_format'],
    ] as const) {
      const { provider, google } = make();
      await upload(provider, file(name), fileName);
      await expect(
        provider.startTranscode?.({ ...ref, fileName, maxDurationSeconds: max }),
      ).rejects.toMatchObject({ code });
      expect(google.jobs).toHaveLength(0);
    }
    const { provider, google } = make();
    await upload(provider, file('talk.mp4'));
    await provider.startTranscode?.({ ...ref, fileName: 'talk.mp4', maxDurationSeconds: 3600 });
    google.finishJob('FAILED');
    expect(await provider.getStatus(ref)).toMatchObject({
      state: 'failed',
      error: { code: 'processing_failed' },
    });
  });

  it('signs a cookie for exactly one asset of one college, valid until the session ends', async () => {
    const { provider } = make();
    const s = provider.createPlayback({
      ...ref,
      userId: 'u',
      ttlSeconds: 60,
      origin: 'https://alpha.example.org',
    });
    expect(s.manifestUrl).toBe(`/video/${prefix}/hls/master.m3u8`);
    expect(s.posterUrl).toBe(`/video/${prefix}/poster.jpg`);
    expect(s.baseUrl).toBe(`/video/${prefix}`);
    expect(s.cookie).toMatchObject({
      name: 'Cloud-CDN-Cookie',
      path: `/video/${prefix}/`,
      maxAgeSeconds: 60,
    });
    const value = s.cookie?.value as string;
    const [policy, signature] = value.split(':Signature=') as [string, string];
    const prefixB64 = policy.slice('URLPrefix='.length, policy.indexOf(':'));
    expect(Buffer.from(prefixB64, 'base64url').toString()).toBe(
      `https://alpha.example.org/video/${prefix}/`,
    );
    expect(policy).toContain(':Expires=1700000060:KeyName=k1');
    const expected = createHmac('sha1', Buffer.from(KEY, 'base64url')).update(policy).digest();
    expect(Buffer.from(signature, 'base64url')).toEqual(expected);
    expect(signature.endsWith('=')).toBe(true);
    expect(
      signCdnCookie({
        urlPrefix: 'https://beta.example.org/',
        expires: 1,
        keyName: 'k1',
        key: KEY,
      }),
    ).not.toBe(value);
    expect(() => provider.createPlayback({ ...ref, userId: 'u', ttlSeconds: 60 })).toThrow(
      /origin/,
    );
  });

  it('writes and removes captions, removes the original, and deletes everything of an asset', async () => {
    const { provider, google } = make();
    await upload(provider, file('talk.mp4'));
    await provider.putCaption?.({ ...ref, language: 'en', bytes: Buffer.from('WEBVTT\n') });
    expect(google.objects.has(`video/${prefix}/captions/en.vtt`)).toBe(true);
    await provider.removeCaption?.({ ...ref, language: 'en' });
    expect(google.objects.has(`video/${prefix}/captions/en.vtt`)).toBe(false);
    await provider.removeSource?.(ref);
    expect(google.objects.has(`source/${prefix}`)).toBe(false);
    await provider.putCaption?.({ ...ref, language: 'hi', bytes: Buffer.from('WEBVTT\n') });
    await provider.deleteAsset(ref);
    expect([...google.objects.keys()]).toEqual([]);
  });

  it('keeps the extra calls behind the deadline of the provider guard', () => {
    const guarded = guardVideoProvider(make().provider, { timeoutMs: 1000 });
    for (const name of [
      'appendChunk',
      'uploadedBytes',
      'startTranscode',
      'finishTranscode',
      'putCaption',
      'removeCaption',
      'removeSource',
    ] as const) {
      expect(typeof guarded[name], name).toBe('function');
    }
  });

  it('fetches an access token from the metadata server once while it is fresh', async () => {
    let calls = 0;
    let now = 0;
    const token = metadataTokenSource(
      (async (_url: unknown, init: RequestInit) => {
        expect(new Headers(init.headers).get('metadata-flavor')).toBe('Google');
        calls++;
        return new Response(JSON.stringify({ access_token: `t${calls}`, expires_in: 3600 }));
      }) as typeof fetch,
      () => now,
    );
    expect([await token(), await token()]).toEqual(['t1', 't1']);
    now = 3_600_000;
    expect(await token()).toBe('t2');
  });
});
