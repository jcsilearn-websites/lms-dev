import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_RECORDING_BYTES, RECORDING_TYPES } from '@lms/backend/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_RECORDING_MB,
  MAX_TAKES,
  microphoneProblem,
  pickMimeType,
  RECORDER_TYPES,
  uploadType,
} from '../src/features/assessments/exam/types/recorder';
import {
  createRecordingUploads,
  type Take,
  UPLOAD_ATTEMPTS,
  type UploadDeps,
} from '../src/features/assessments/exam/types/recordingUploads';
import { ApiError } from '../src/shared/api/client';

// What a browser records and what happens to it: the container chosen, the server's limits, and an upload that survives a bad
// connection under ONE request key, gives up after a bounded number of tries and says plainly when it came too late.

const take = (over: Partial<Take> = {}): Take => ({
  offeringId: 'o',
  attemptId: 'a',
  position: 1,
  blob: new Blob(['abc']),
  contentType: 'audio/webm',
  ...over,
});
const target = { url: '/put', method: 'PUT' as const, headers: {}, expiresAt: '' };
const offline = () => new ApiError(0, 'network_error', 'No connection');

function setup(over: Partial<UploadDeps> = {}) {
  let keys = 0;
  const deps = {
    begin: vi.fn(async () => ({
      recordingId: 'r1',
      status: 'pending' as const,
      upload: target,
      maxSeconds: 60,
    })),
    put: vi.fn(async () => {}),
    confirm: vi.fn(async () => ({
      recordingId: 'r1',
      status: 'ready' as const,
      durationSeconds: 4,
    })),
    sleep: vi.fn(async () => {}),
    random: () => 0.5,
    newKey: () => `key-${++keys}`,
    ...over,
  };
  return { deps, store: createRecordingUploads(deps as unknown as UploadDeps) };
}
const settled = async (store: ReturnType<typeof setup>['store']) =>
  vi.waitFor(() => expect(['saved', 'failed']).toContain(store.get('a', 1)?.state.phase));

describe('recording in a browser', () => {
  it('prefers WebM Opus, falls back to MP4 (Safari) and Ogg, and only offers containers the server takes', () => {
    expect(pickMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickMimeType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickMimeType((t) => t.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
    expect(pickMimeType(() => false)).toBeNull();
    for (const t of RECORDER_TYPES) expect(RECORDING_TYPES).toContain(uploadType(t));
    expect(uploadType('video/webm')).toBeNull();
  });

  it('states the limits the server and the database enforce', () => {
    expect(MAX_RECORDING_MB * 1024 * 1024).toBe(MAX_RECORDING_BYTES);
    // vitest runs in the frontend package
    const sql = readFileSync(resolve('../backend/migrations/0086_speaking_recordings.sql'), 'utf8');
    expect(sql).toContain(`r.status <> 'deleted') >= ${MAX_TAKES} THEN`);
  });

  it('says what to do about a blocked, missing or busy microphone', () => {
    const named = (name: string) => microphoneProblem(Object.assign(new Error('x'), { name }));
    expect(named('NotAllowedError')).toMatch(/blocked/);
    expect(named('NotFoundError')).toMatch(/No microphone/);
    expect(named('NotReadableError')).toMatch(/other programs/);
    expect(named('TypeError')).toMatch(/cannot record/);
  });
});

describe('uploading a recording', () => {
  it('begins, puts the bytes, confirms, and says it is saved', async () => {
    const { deps, store } = setup();
    store.start(take());
    await settled(store);
    expect(store.get('a', 1)?.state).toEqual({ phase: 'saved', recordingId: 'r1', seconds: 4 });
    expect(deps.put).toHaveBeenCalledTimes(1);
    expect(store.unsaved('a')).toEqual([]);
  });

  it('tries again after a dropped connection with the same request key, and skips bytes already stored', async () => {
    const begin = vi
      .fn()
      .mockRejectedValueOnce(offline())
      .mockResolvedValueOnce({ recordingId: 'r1', status: 'pending', upload: target })
      .mockResolvedValueOnce({ recordingId: 'r1', status: 'ready', upload: null });
    const confirm = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(503, 'storage_unavailable', 'x'))
      .mockResolvedValue({ recordingId: 'r1', status: 'ready', durationSeconds: 4 });
    const { deps, store } = setup({ begin, confirm });
    store.start(take());
    await settled(store);
    expect(store.get('a', 1)?.state.phase).toBe('saved');
    expect(begin.mock.calls.map((c) => c[2].requestKey)).toEqual(['key-1', 'key-1', 'key-1']);
    expect(deps.put).toHaveBeenCalledTimes(1);
    expect(deps.sleep).toHaveBeenCalledTimes(2);
  });

  it('gives up after a bounded number of tries and can be asked again', async () => {
    const begin = vi.fn().mockRejectedValue(offline());
    const { store } = setup({ begin });
    store.start(take());
    await settled(store);
    expect(begin).toHaveBeenCalledTimes(UPLOAD_ATTEMPTS);
    expect(store.get('a', 1)?.state).toMatchObject({ phase: 'failed', canRetry: true });
    expect(store.unsaved('a')).toEqual([1]);
    store.retryAll();
    await settled(store);
    expect(begin).toHaveBeenCalledTimes(UPLOAD_ATTEMPTS * 2);
    expect(begin.mock.calls.at(-1)?.[2].requestKey).toBe('key-1');
  });

  it('says plainly when the exam closed first, and does not try again', async () => {
    const begin = vi.fn().mockRejectedValue(new ApiError(409, 'attempt_closed', 'over'));
    const { store } = setup({ begin });
    store.start(take());
    await settled(store);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(store.get('a', 1)?.state).toEqual({
      phase: 'failed',
      canRetry: false,
      message: 'The exam closed before this recording was saved, so it will not be marked.',
    });
  });

  it('lets a newer take replace an older one that is still going', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const put = vi.fn().mockImplementationOnce(() => gate);
    put.mockResolvedValue(undefined);
    const confirm = vi.fn(async () => ({
      recordingId: 'r2',
      status: 'ready' as const,
      durationSeconds: 2,
    }));
    const { store } = setup({ put, confirm });
    store.start(take());
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    store.start(take({ blob: new Blob(['newer']) }));
    await settled(store);
    release();
    await Promise.resolve();
    expect(store.get('a', 1)?.requestKey).toBe('key-2');
    expect(store.get('a', 1)?.state.phase).toBe('saved');
  });
});
