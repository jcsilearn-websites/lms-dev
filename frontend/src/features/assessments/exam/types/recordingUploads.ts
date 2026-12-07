import { ApiError } from '../../../../shared/api/client';
import { describeError } from '../../../../shared/api/errors';
import { ownOriginOnly } from '../../../../shared/api/uploadTarget';
import { beginRecording, confirmRecording } from '../../assessments.api';
import type { UploadType } from './recorder';

// The uploads of spoken answers. They live OUTSIDE the screens: moving to another question, handing in or reaching the result page
// does not stop one. Each take has one request key, so every retry names the same recording on the server; a newer take of the
// same question replaces the older one here. Kept in memory only: a reload during an upload loses the take (the page warns).

export type UploadState =
  | { phase: 'uploading'; progress: number }
  | { phase: 'waiting'; attempt: number }
  | { phase: 'saved'; recordingId: string; seconds: number }
  | { phase: 'failed'; message: string; canRetry: boolean };

export interface Take {
  offeringId: string;
  attemptId: string;
  position: number;
  blob: Blob;
  contentType: UploadType;
}

export interface Entry {
  take: Take;
  requestKey: string;
  state: UploadState;
}

type Begin = typeof beginRecording;
type Target = NonNullable<Awaited<ReturnType<Begin>>['upload']>;

export interface UploadDeps {
  begin: Begin;
  confirm: typeof confirmRecording;
  put: (target: Target, blob: Blob, onProgress: (fraction: number) => void) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  newKey: () => string;
}

/** Tries in one go before the learner is asked to press "Try again" (about half a minute of waiting). */
export const UPLOAD_ATTEMPTS = 6;

/** Worth sending again: no connection, a busy or failing server, or storage that has not got the bytes yet. */
const passing = (err: unknown) =>
  err instanceof ApiError &&
  (err.status === 0 ||
    err.status >= 500 ||
    err.code === 'upload_missing' ||
    (err.status === 429 && err.retryAfterSeconds !== null));

function explain(err: unknown): string {
  if (err instanceof ApiError && err.code === 'attempt_closed')
    return 'The exam closed before this recording was saved, so it will not be marked.';
  return `This recording is not saved. ${describeError(err)}`;
}

function putWithProgress(target: Target, blob: Blob, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.url);
    ownOriginOnly(xhr, target.url);
    for (const [k, v] of Object.entries(target.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ApiError(xhr.status, 'upload_failed', 'The upload failed.'));
    xhr.onerror = () =>
      reject(
        new ApiError(0, 'network_error', 'The upload was interrupted. Check your connection.'),
      );
    xhr.send(blob);
  });
}

export function createRecordingUploads(deps: UploadDeps) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const id = (attemptId: string, position: number) => `${attemptId}:${position}`;
  let version = 0;
  const changed = () => {
    version += 1;
    for (const f of listeners) f();
  };
  /** false when a newer take has replaced this one: the older one stops quietly */
  const set = (entry: Entry, state: UploadState) => {
    const key = id(entry.take.attemptId, entry.take.position);
    if (entries.get(key)?.requestKey !== entry.requestKey) return false;
    entries.set(key, { ...entry, state });
    changed();
    return true;
  };

  async function run(entry: Entry) {
    const { take, requestKey } = entry;
    for (let attempt = 1; ; attempt++) {
      if (!set(entry, { phase: 'uploading', progress: 0 })) return;
      try {
        const begun = await deps.begin(take.offeringId, take.attemptId, {
          position: take.position,
          requestKey,
          contentType: take.contentType,
          size: take.blob.size,
        });
        if (begun.upload)
          await deps.put(begun.upload, take.blob, (progress) => {
            set(entry, { phase: 'uploading', progress });
          });
        const done = await deps.confirm(take.offeringId, take.attemptId, begun.recordingId);
        set(entry, {
          phase: 'saved',
          recordingId: done.recordingId,
          seconds: done.durationSeconds,
        });
        return;
      } catch (err) {
        if (!passing(err) || attempt >= UPLOAD_ATTEMPTS) {
          set(entry, { phase: 'failed', message: explain(err), canRetry: passing(err) });
          return;
        }
        if (!set(entry, { phase: 'waiting', attempt })) return;
        const base = Math.min(1000 * 2 ** (attempt - 1), 16_000);
        await deps.sleep(base / 2 + deps.random() * base);
      }
    }
  }

  const store = {
    start(take: Take) {
      const entry: Entry = {
        take,
        requestKey: deps.newKey(),
        state: { phase: 'uploading', progress: 0 },
      };
      entries.set(id(take.attemptId, take.position), entry);
      void run(entry);
    },
    /** The same take, the same request key. */
    retry(attemptId: string, position: number) {
      const entry = entries.get(id(attemptId, position));
      if (entry?.state.phase === 'failed' && entry.state.canRetry) void run(entry);
    },
    /** The connection is back: everything that gave up goes again. */
    retryAll() {
      for (const e of entries.values()) store.retry(e.take.attemptId, e.take.position);
    },
    get: (attemptId: string, position: number) => entries.get(id(attemptId, position)),
    forAttempt: (attemptId: string) =>
      [...entries.values()]
        .filter((e) => e.take.attemptId === attemptId)
        .sort((a, b) => a.take.position - b.take.position),
    /** The questions whose latest take has not reached the server. */
    unsaved: (attemptId: string) =>
      store
        .forAttempt(attemptId)
        .filter((e) => e.state.phase !== 'saved')
        .map((e) => e.take.position),
    busy: () => [...entries.values()].some((e) => e.state.phase !== 'saved'),
    subscribe(f: () => void) {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    version: () => version,
  };
  return store;
}

export type RecordingUploads = ReturnType<typeof createRecordingUploads>;

export const recordingUploads = createRecordingUploads({
  begin: beginRecording,
  confirm: confirmRecording,
  put: putWithProgress,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  random: Math.random,
  newKey: () => crypto.randomUUID(),
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => recordingUploads.retryAll());
  window.addEventListener('beforeunload', (e) => {
    if (recordingUploads.busy()) e.preventDefault();
  });
}
