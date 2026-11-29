import { createHmac } from 'node:crypto';
import { DEFAULT_PROBE_LIMITS, outputFps, planRenditions, VideoRejectedError } from '../ffmpeg';
import {
  type AssetRef,
  assetPrefix,
  type PlaybackSession,
  type ProviderStatus,
  type TranscodeOutput,
  type TranscodeStart,
  type UploadInstructions,
  type VideoProvider,
  VideoUnavailableError,
} from '../provider';
import { createGoogleApi, type FetchLike, type TokenSource } from './api';
import { probeMp4 } from './probe-mp4';

// The production video provider: Cloud Storage + Transcoder API + Cloud CDN (docs/deploy-gcp.md, "Video").
//
// Upload: the browser keeps using the chunked protocol; the API streams each chunk into a Cloud Storage resumable upload.
// Transcode: the worker reads the source's header, starts ONE Transcoder job and looks again later (the job queue defers it).
// Playback: the CDN serves `/video/<tenant>/<asset>/...` on the college's own host from a private bucket and validates a signed
// cookie scoped to that one asset. This API is not on the segment path.
//
// One bucket, three prefixes:
//   source/<tenant>/<asset>        the uploaded original
//   state/<tenant>/<asset>.json    upload session and transcode job (never reachable through the CDN: no cookie covers it)
//   video/<tenant>/<asset>/...     what the CDN serves: hls/, poster.jpg, captions/

export interface GcpVideoConfig {
  project: string;
  region: string;
  bucket: string;
  /** name of the signed-request key configured on the CDN backend bucket */
  cdnKeyName: string;
  /** that key: 16 random bytes, base64url */
  cdnKey: string;
  chunkBytes: number;
  now?: () => number;
  fetch?: FetchLike;
  token?: TokenSource;
}

/** The path the load balancer routes to the video bucket; also the object prefix, so no URL rewrite is needed. */
export const CDN_PATH = 'video';
const COOKIE = 'Cloud-CDN-Cookie';
const SEGMENT = '6s';
const AUDIO_BPS = 96_000;
const MIN_SECONDS = 5; // the Transcoder API refuses shorter inputs

interface State {
  size: number;
  session: string;
  job?: { name: string; source: TranscodeStart };
}

const sourceObject = (r: AssetRef) => `source/${assetPrefix(r)}`;
const stateObject = (r: AssetRef) => `state/${assetPrefix(r)}.json`;
const publicPrefix = (r: AssetRef) => `${CDN_PATH}/${assetPrefix(r)}`;

/** URL-safe base64 WITH padding, as Cloud CDN's own samples produce it. */
const b64url = (b: Buffer) => b.toString('base64').replaceAll('+', '-').replaceAll('/', '_');

/** The value of a Cloud CDN signed cookie for everything below `urlPrefix`, until `expires` (epoch seconds). */
export function signCdnCookie(input: {
  urlPrefix: string;
  expires: number;
  keyName: string;
  key: string;
}): string {
  const policy = `URLPrefix=${b64url(Buffer.from(input.urlPrefix))}:Expires=${input.expires}:KeyName=${input.keyName}`;
  const mac = createHmac('sha1', Buffer.from(input.key, 'base64url')).update(policy).digest();
  return `${policy}:Signature=${b64url(mac)}`;
}

export function transcoderJob(input: {
  inputUri: string;
  outputUri: string;
  source: TranscodeStart;
  labels: Record<string, string>;
}): Record<string, unknown> {
  const { source } = input;
  const segmentSettings = { segmentDuration: SEGMENT, individualSegments: true };
  const mux = (key: string, stream: string) => ({
    key,
    container: 'fmp4',
    elementaryStreams: [stream],
    segmentSettings,
  });
  const videos = source.renditions.map((r) => ({
    key: `v_${r.name}`,
    videoStream: {
      h264: {
        widthPixels: r.width,
        heightPixels: r.height,
        bitrateBps: r.videoKbps * 1000,
        frameRate: outputFps(source.fps),
        gopDuration: '2s',
        profile: 'main',
      },
    },
  }));
  const muxStreams = [
    ...source.renditions.map((r) => mux(`hls_${r.name}`, `v_${r.name}`)),
    ...(source.hasAudio ? [mux('hls_audio', 'audio')] : []),
  ];
  const top = source.renditions.at(-1);
  return {
    labels: input.labels,
    config: {
      inputs: [{ key: 'input0', uri: input.inputUri }],
      elementaryStreams: [
        ...videos,
        ...(source.hasAudio
          ? [{ key: 'audio', audioStream: { codec: 'aac', bitrateBps: AUDIO_BPS } }]
          : []),
      ],
      muxStreams,
      manifests: [
        { fileName: 'master.m3u8', type: 'HLS', muxStreams: muxStreams.map((m) => m.key) },
      ],
      spriteSheets: [
        {
          filePrefix: 'poster',
          spriteWidthPixels: top?.width,
          columnCount: 1,
          rowCount: 1,
          totalCount: 1,
          quality: 80,
        },
      ],
      output: { uri: input.outputUri },
    },
  };
}

export function createGcpVideoProvider(config: GcpVideoConfig): VideoProvider {
  const api = createGoogleApi({
    ...(config.fetch ? { fetch: config.fetch } : {}),
    ...(config.token ? { token: config.token } : {}),
  });
  const now = config.now ?? (() => Date.now());
  const { bucket } = config;

  const readState = (r: AssetRef) => api.readJson<State>(bucket, stateObject(r));
  const writeState = (r: AssetRef, s: State) =>
    api.write(bucket, stateObject(r), Buffer.from(JSON.stringify(s)), 'application/json');

  async function stored(r: AssetRef, state: State): Promise<number> {
    const done = await api.sizeOf(bucket, sourceObject(r));
    return done ?? api.uploadStatus(state.session, state.size);
  }

  return {
    kind: 'gcp',
    processesInWorker: false,

    async createUpload({ size, tenantId, assetId }): Promise<UploadInstructions> {
      const ref = { tenantId, assetId };
      const session = await api.startUpload(bucket, sourceObject(ref), size);
      await writeState(ref, { size, session });
      return { protocol: 'chunked', chunkBytes: config.chunkBytes };
    },

    async appendChunk({ offset, body, maxBytes, ...ref }) {
      const state = await readState(ref);
      if (!state) throw new VideoUnavailableError('the upload session is missing');
      const end = await api.putChunk(state.session, {
        offset,
        length: maxBytes,
        total: state.size,
        body,
      });
      return Math.max(0, end - offset);
    },

    async uploadedBytes(ref) {
      const state = await readState(ref);
      return state ? stored(ref, state) : 0;
    },

    async startTranscode({ fileName, maxDurationSeconds, ...ref }): Promise<TranscodeStart> {
      const state = await readState(ref);
      if (!state) throw new VideoUnavailableError('the upload state is missing');
      if (state.job) return state.job.source;
      const size = await api.sizeOf(bucket, sourceObject(ref));
      if (size === null) throw new VideoUnavailableError('the uploaded original is missing');
      if (!/\.(mp4|mov)$/i.test(fileName)) {
        throw new VideoRejectedError(
          'unsupported_format',
          'This video cannot be converted here. Upload it as an MP4 or MOV file.',
        );
      }
      const info = await probeMp4(
        (start, length) =>
          api.readRange(bucket, sourceObject(ref), start, Math.min(length, size - start)),
        size,
      );
      if (info.durationSeconds < MIN_SECONDS) {
        throw new VideoRejectedError('corrupt', `A video must be at least ${MIN_SECONDS} seconds.`);
      }
      if (info.durationSeconds > maxDurationSeconds) {
        throw new VideoRejectedError(
          'too_long',
          `The video is longer than ${Math.round(maxDurationSeconds / 60)} minutes.`,
        );
      }
      const short = Math.min(info.width, info.height);
      const long = Math.max(info.width, info.height);
      if (short < DEFAULT_PROBE_LIMITS.minSide || long > DEFAULT_PROBE_LIMITS.maxSide) {
        throw new VideoRejectedError('bad_dimensions', 'The picture size is not supported.');
      }
      const source: TranscodeStart = {
        ...info,
        formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
        renditions: planRenditions(info.width, info.height).map((r) => ({
          name: r.name,
          width: r.width,
          height: r.height,
          videoKbps: r.videoKbps,
        })),
      };
      const job = await api.createTranscoderJob(
        config.project,
        config.region,
        transcoderJob({
          inputUri: `gs://${bucket}/${sourceObject(ref)}`,
          outputUri: `gs://${bucket}/${publicPrefix(ref)}/hls/`,
          source,
          labels: { tenant: ref.tenantId, asset: ref.assetId },
        }),
      );
      if (!job.name) {
        throw new VideoRejectedError('unsupported_format', 'This video could not be converted.');
      }
      // a crash between these two calls starts a second job later, which writes the same files again
      await writeState(ref, { ...state, job: { name: job.name, source } });
      return source;
    },

    async getStatus(ref): Promise<ProviderStatus | null> {
      const state = await readState(ref);
      if (!state?.job) return null;
      const job = await api.getTranscoderJob(state.job.name);
      if (job.state === 'SUCCEEDED') return { state: 'ready', progress: 100 };
      if (job.state === 'FAILED') {
        return {
          state: 'failed',
          error: {
            code: 'processing_failed',
            message: 'We could not convert this video. Try exporting it again.',
          },
        };
      }
      return { state: 'processing' };
    },

    async finishTranscode(ref): Promise<TranscodeOutput> {
      const state = await readState(ref);
      if (!state?.job) throw new VideoUnavailableError('there is no finished transcode');
      const hlsPrefix = `${publicPrefix(ref)}/hls`;
      const files = await api.list(bucket, `${hlsPrefix}/`);
      const names = files.map((f) => ({ name: f.name.slice(hlsPrefix.length + 1), size: f.size }));
      const bytesOf = (stream: string) =>
        names
          .filter((f) => f.name.startsWith(stream) && f.name.endsWith('.m4s'))
          .reduce((sum, f) => sum + f.size, 0);
      const audio = bytesOf('hls_audio');
      const renditions = state.job.source.renditions.map((r) => ({
        ...r,
        bytes: bytesOf(`hls_${r.name}`) + audio,
      }));
      if (!names.some((f) => f.name === 'master.m3u8') || renditions.some((r) => r.bytes === 0)) {
        throw new VideoUnavailableError('the transcode output is incomplete');
      }
      // the sprite sheet's file name carries a counter: give the poster one fixed name
      const posterKey = `${publicPrefix(ref)}/poster.jpg`;
      const sheet = names.find((f) => /^poster\d+\.jpe?g$/.test(f.name));
      if (sheet) await api.copy(bucket, `${hlsPrefix}/${sheet.name}`, posterKey);
      return { renditions, hlsPrefix, posterKey };
    },

    createPlayback({ tenantId, assetId, ttlSeconds, origin }): PlaybackSession {
      if (!origin) throw new VideoUnavailableError('no origin to sign playback for');
      const ref = { tenantId, assetId };
      const expires = Math.floor(now() / 1000) + ttlSeconds;
      const path = `/${publicPrefix(ref)}`;
      return {
        manifestUrl: `${path}/hls/master.m3u8`,
        posterUrl: `${path}/poster.jpg`,
        baseUrl: path,
        expiresAt: new Date(expires * 1000),
        cookie: {
          name: COOKIE,
          value: signCdnCookie({
            // the trailing slash matters: the prefix is matched as text
            urlPrefix: `${origin}${path}/`,
            expires,
            keyName: config.cdnKeyName,
            key: config.cdnKey,
          }),
          path: `${path}/`,
          maxAgeSeconds: ttlSeconds,
        },
      };
    },

    async putCaption({ language, bytes, ...ref }) {
      await api.write(
        bucket,
        `${publicPrefix(ref)}/captions/${language}.vtt`,
        bytes,
        'text/vtt; charset=utf-8',
      );
    },

    async removeCaption({ language, ...ref }) {
      await api.remove(bucket, `${publicPrefix(ref)}/captions/${language}.vtt`);
    },

    async removeSource(ref) {
      await api.remove(bucket, sourceObject(ref));
    },

    async deleteAsset(ref) {
      for (const f of await api.list(bucket, `${publicPrefix(ref)}/`)) {
        await api.remove(bucket, f.name);
      }
      await api.remove(bucket, sourceObject(ref));
      await api.remove(bucket, stateObject(ref));
    },
  };
}
