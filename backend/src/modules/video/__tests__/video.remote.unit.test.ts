import { describe, expect, it, vi } from 'vitest';
import { createGcpVideoProvider, type VideoProvider } from '../../../core/video';
import { createFakeGoogle } from '../../../core/video/__tests__/fake-google';
import { createVideoService, type VideoConfig } from '../video.service';

// The service with a provider that transcodes elsewhere (VIDEO_PROVIDER=gcp): the worker job starts it, hands itself back while it
// runs, and records the result. Fake repository, fake database, no media.

const TENANT = '01900000-0000-7000-8000-000000000001';
const ASSET = '01900000-0000-7000-8000-000000000002';

const config: VideoConfig = {
  maxBytes: 1,
  maxDurationSeconds: 3600,
  chunkBytes: 262_144,
  playbackTtlSeconds: 60,
  sourceRetentionDays: 30,
  graceHours: 24,
  workDir: '.unused',
  ffmpegPath: 'ffmpeg-is-never-run',
  ffprobePath: 'ffprobe-is-never-run',
  timeoutFactor: 8,
  threads: 0,
  purgeEveryMs: 1000,
};

const source = {
  container: 'mp4' as const,
  formatName: 'mov,mp4',
  durationSeconds: 6.4,
  width: 640,
  height: 360,
  fps: 25,
  videoCodec: 'avc1',
  audioCodec: 'mp4a',
  hasAudio: true,
  renditions: [{ name: '360p', width: 640, height: 360, videoKbps: 400 }],
};
const output = {
  renditions: [{ name: '360p', width: 640, height: 360, videoKbps: 400, bytes: 1000 }],
  hlsPrefix: 'video/t/a/hls',
  posterKey: 'video/t/a/poster.jpg',
};

function make(over: Partial<VideoProvider>) {
  const repo = {
    findForProcessing: vi.fn(async () => ({ status: 'processing', original_name: 'talk.mp4' })),
    setProbed: vi.fn(async () => true),
    markReady: vi.fn(async () => true),
    markFailed: vi.fn(async () => true),
  };
  const provider: VideoProvider = {
    ...createGcpVideoProvider({
      project: 'p',
      region: 'asia-south1',
      bucket: 'b',
      cdnKeyName: 'k',
      cdnKey: Buffer.alloc(16).toString('base64url'),
      chunkBytes: 262_144,
      fetch: createFakeGoogle().fetch,
      token: async () => 't',
    }),
    startTranscode: vi.fn(async () => source),
    getStatus: vi.fn(async () => ({ state: 'ready' as const })),
    finishTranscode: vi.fn(async () => output),
    deleteAsset: vi.fn(async () => undefined),
    ...over,
  };
  const service = createVideoService({
    db: {
      withTenant: async (_t: string, fn: (tx: unknown) => unknown) => fn({}),
      withoutTenant: async (fn: (c: unknown) => unknown) => fn({}),
    } as never,
    videoRepo: repo as never,
    provider,
    jobs: { notifyEnqueued: () => undefined },
    config,
  });
  const run = (attempt = 1) =>
    service.process(TENANT, ASSET, {
      jobId: 'j',
      attempt,
      maxAttempts: 3,
      signal: new AbortController().signal,
    });
  return { repo, provider, service, run };
}

describe('processing with a transcoding provider', () => {
  it('hands the job back while the provider works, without finishing anything', async () => {
    const { repo, run } = make({ getStatus: async () => ({ state: 'processing' }) });
    await expect(run()).rejects.toMatchObject({ name: 'DeferJobError', delaySeconds: 15 });
    expect(repo.setProbed).toHaveBeenCalledWith(
      expect.anything(),
      TENANT,
      ASSET,
      expect.objectContaining({ durationMs: 6400, width: 640, hasAudio: true }),
    );
    expect(repo.markReady).not.toHaveBeenCalled();
    expect(repo.markFailed).not.toHaveBeenCalled();
  });

  it('records the renditions when the provider is done', async () => {
    const { repo, run } = make({});
    expect(await run()).toEqual({ renditions: 1 });
    expect(repo.markReady).toHaveBeenCalledWith(expect.anything(), TENANT, ASSET, {
      ...output,
      retentionDays: 30,
    });
  });

  it('deletes the output of a video that was deleted meanwhile', async () => {
    const t = make({});
    t.repo.markReady.mockResolvedValueOnce(false);
    await t.run();
    expect(t.provider.deleteAsset).toHaveBeenCalledWith({ tenantId: TENANT, assetId: ASSET });
  });

  it('marks the video failed when the provider says so', async () => {
    const { repo, run } = make({
      getStatus: async () => ({ state: 'failed', error: { code: 'x', message: 'No.' } }),
    });
    expect(await run()).toEqual({ failed: 1 });
    expect(repo.markFailed).toHaveBeenCalledWith(expect.anything(), TENANT, ASSET, {
      code: 'x',
      message: 'No.',
    });
  });

  it('retries a provider outage, and gives up only at the last attempt', async () => {
    const { repo, run } = make({
      startTranscode: async () => {
        throw new Error('503');
      },
    });
    await expect(run(1)).rejects.toThrow('503');
    expect(repo.markFailed).not.toHaveBeenCalled();
    expect(await run(3)).toEqual({ failed: 1 });
  });

  it('asks the provider for the resume point and signs playback for the given origin', () => {
    const { service } = make({});
    const session = service.createPlayback(
      { tenantId: TENANT, userId: 'u' } as never,
      { assetId: ASSET, durationMs: 1, resumeSeconds: null, renditions: [], captions: [] },
      'https://alpha.example.org',
    );
    expect(session.manifestUrl).toBe(`/video/${TENANT}/${ASSET}/hls/master.m3u8`);
    expect(session.cookie?.path).toBe(`/video/${TENANT}/${ASSET}/`);
  });
});
