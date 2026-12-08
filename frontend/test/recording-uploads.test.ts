import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_RECORDING_BYTES, RECORDING_TYPES } from '@lms/backend/contracts';
import { describe, expect, it, vi } from 'vitest';
import { waitForRecordings } from '../src/features/assessments/exam/types/handIn';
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
import { createTakeStore, type StoredTake } from '../src/features/assessments/exam/types/takeStore';
import { ApiError } from '../src/shared/api/client';
import { clearServiceWorkerCaches, TAKES_DATABASE } from '../src/sw/clearCaches';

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

/** The browser's storage, as a Map that outlives a "reload" (a new upload store on the same shelf). */
function memory() {
  const kept = new Map<string, StoredTake>();
  const takes = createTakeStore({
    all: async () => [...kept.values()],
    put: async (key, value) => {
      kept.set(key, value);
    },
    delete: async (key) => {
      kept.delete(key);
    },
  });
  return { kept, takes };
}
const mine = { userId: 'u1', expiresAt: 5_000 };
const held = (over: Partial<StoredTake> = {}): StoredTake => ({
  ...take(),
  ...mine,
  requestKey: 'k',
  ...over,
});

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
    takes: memory().takes,
    now: () => 1_000,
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

describe('the copy kept on the device', () => {
  it('is made when recording stops and deleted once the server has it', async () => {
    const { kept, takes } = memory();
    let release = () => {};
    const confirm = vi.fn(
      () =>
        new Promise((r) => {
          release = () => r({ recordingId: 'r1', status: 'ready', durationSeconds: 4 });
        }),
    );
    const { store } = setup({ takes, confirm: confirm as never });
    await store.restore('a', mine);
    store.start(take());
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
    expect([...kept.values()]).toMatchObject([{ userId: 'u1', requestKey: 'key-1' }]);
    expect(store.running('a')).toBe(true);
    release();
    await settled(store);
    await vi.waitFor(() => expect(kept.size).toBe(0));
    expect(store.running()).toBe(false);
  });

  it('is not made when it is not known whose exam it is', async () => {
    const { kept, takes } = memory();
    const { store } = setup({ takes, begin: vi.fn().mockRejectedValue(offline()) });
    store.start(take());
    await settled(store);
    expect(kept.size).toBe(0);
  });

  it('survives a reload and goes again under the same request key', async () => {
    const { kept, takes } = memory();
    const first = setup({ takes, begin: vi.fn().mockRejectedValue(offline()) });
    await first.store.restore('a', mine);
    first.store.start(take());
    await settled(first.store);
    // given up for now, but kept: and no longer something that stops the page from being left
    expect(kept.size).toBe(1);
    expect(first.store.running()).toBe(false);

    const second = setup({ takes });
    await second.store.restore('a', mine);
    await settled(second.store);
    expect(vi.mocked(second.deps.begin).mock.calls[0]).toMatchObject([
      'o',
      'a',
      { requestKey: 'key-1' },
    ]);
    expect(second.store.get('a', 1)?.state.phase).toBe('saved');
    await vi.waitFor(() => expect(kept.size).toBe(0));
  });

  it('is deleted when the server refuses it for good', async () => {
    const { kept, takes } = memory();
    const begin = vi.fn().mockRejectedValue(new ApiError(409, 'attempt_closed', 'over'));
    const { store } = setup({ takes, begin });
    await store.restore('a', mine);
    store.start(take());
    await settled(store);
    await vi.waitFor(() => expect(kept.size).toBe(0));
  });

  it('is deleted at hand-in or close, for that attempt only', async () => {
    const { kept, takes } = memory();
    await takes.save(held());
    await takes.save(held({ attemptId: 'b' }));
    const { store } = setup({ takes });
    await store.forget('a');
    expect([...kept.values()].map((t) => t.attemptId)).toEqual(['b']);
  });

  it('is deleted when it can no longer count, and when somebody else opens an exam here', async () => {
    const { kept, takes } = memory();
    await takes.save(held({ attemptId: 'old', expiresAt: 900 }));
    await takes.save(held({ attemptId: 'live' }));
    await takes.sweep(1_000);
    expect([...kept.values()].map((t) => t.attemptId)).toEqual(['live']);
    await takes.save(held({ attemptId: 'theirs', userId: 'u2' }));
    expect(await takes.restore('u1', 'theirs', 1_000)).toEqual([]);
    expect([...kept.values()].map((t) => t.attemptId)).toEqual(['live']);
  });

  it('is deleted with the whole database at sign-out and when the session ends', async () => {
    const deleteDatabase = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase });
    await clearServiceWorkerCaches();
    expect(deleteDatabase).toHaveBeenCalledWith(TAKES_DATABASE);
    vi.unstubAllGlobals();
    // an erased account has no session left: its next request is a 401, which runs the same deletion
    for (const file of ['src/main.tsx', 'src/features/auth/auth.api.ts'])
      expect(readFileSync(resolve(file), 'utf8')).toContain('clearServiceWorkerCaches()');
  });
});

describe('waiting before a hand-in', () => {
  it('waits until every recording is saved, trying again what gave up', async () => {
    const begin = vi.fn();
    for (let i = 0; i < UPLOAD_ATTEMPTS; i++) begin.mockRejectedValueOnce(offline());
    begin.mockResolvedValue({ recordingId: 'r1', status: 'ready', upload: null });
    const { store } = setup({ begin });
    store.start(take());
    expect(await waitForRecordings(store, 'a', { ms: 10_000 })).toBe('saved');
  });

  it('gives up after the grace window, and at once when waiting cannot help', async () => {
    const never = setup({ begin: vi.fn(() => new Promise(() => {})) as never });
    never.store.start(take());
    expect(await waitForRecordings(never.store, 'a', { ms: 20 })).toBe('stuck');

    const refused = setup({
      begin: vi.fn().mockRejectedValue(new ApiError(409, 'attempt_closed', 'over')),
    });
    refused.store.start(take());
    expect(await waitForRecordings(refused.store, 'a')).toBe('stuck');
  });

  it('stops when the caller no longer waits', async () => {
    const { store } = setup({ begin: vi.fn(() => new Promise(() => {})) as never });
    store.start(take());
    expect(await waitForRecordings(store, 'a', { stop: () => true })).toBe('stopped');
  });
});
