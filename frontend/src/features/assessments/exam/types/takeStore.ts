import { TAKES_DATABASE } from '../../../../sw/clearCaches';
import type { UploadType } from './recorder';

// A recording that has not reached the server yet, kept in THIS browser so that a reload does not lose it. It is the learner's
// voice, so it stays as short as possible (docs/data-retention.md): removed when it is saved or refused for good, when the attempt
// is handed in or closed, at sign-out or a 401 (sw/clearCaches.ts deletes the whole database), when somebody else opens an exam
// here, and after the exam's close plus the two-minute grace (swept at start-up). Nothing here ever throws: without storage the
// recording still uploads from memory.

export interface StoredTake {
  userId: string;
  offeringId: string;
  attemptId: string;
  position: number;
  blob: Blob;
  contentType: UploadType;
  requestKey: string;
  /** after this the recording cannot count any more (the close plus the grace) */
  expiresAt: number;
}

/** The few operations needed of a key-value store (IndexedDB here, a Map in the tests). */
export interface Shelf {
  all(): Promise<StoredTake[]>;
  put(key: string, take: StoredTake): Promise<void>;
  delete(key: string): Promise<void>;
}

const keyOf = (attemptId: string, position: number) => `${attemptId}:${position}`;

export function createTakeStore(shelf: Shelf) {
  // one operation after the other: a removal never overtakes the save before it
  let tail: Promise<unknown> = Promise.resolve();
  const queued = <T>(work: () => Promise<T>, otherwise: T): Promise<T> => {
    const next = tail.then(work).catch(() => otherwise);
    tail = next;
    return next;
  };
  const drop = async (which: (t: StoredTake) => boolean) => {
    for (const t of await shelf.all())
      if (which(t)) await shelf.delete(keyOf(t.attemptId, t.position));
  };
  return {
    save: (take: StoredTake) =>
      queued(() => shelf.put(keyOf(take.attemptId, take.position), take), undefined),
    remove: (attemptId: string, position: number) =>
      queued(() => shelf.delete(keyOf(attemptId, position)), undefined),
    removeAttempt: (attemptId: string) =>
      queued(() => drop((t) => t.attemptId === attemptId), undefined),
    sweep: (now: number) => queued(() => drop((t) => t.expiresAt <= now), undefined),
    /** The unsent takes of this person's attempt. Whatever is somebody else's, or too old to count, is deleted on the way. */
    restore: (userId: string, attemptId: string, now: number) =>
      queued(async () => {
        await drop((t) => t.userId !== userId || t.expiresAt <= now);
        return (await shelf.all()).filter((t) => t.attemptId === attemptId);
      }, [] as StoredTake[]),
  };
}

export type TakeStore = ReturnType<typeof createTakeStore>;

const STORE = 'takes';

/** Opened and closed for every operation, so that deleting the database at sign-out is never blocked. */
function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no storage'));
    const open = indexedDB.open(TAKES_DATABASE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

// The bytes are stored as an ArrayBuffer, not as a Blob: some WebKit builds (private windows among them) refuse a Blob here.
type Row = Omit<StoredTake, 'blob'> & { bytes: ArrayBuffer };

export const takeStore = createTakeStore({
  all: async () =>
    (await withStore('readonly', (s) => s.getAll() as IDBRequest<Row[]>)).map(
      ({ bytes, ...rest }) => ({ ...rest, blob: new Blob([bytes], { type: rest.contentType }) }),
    ),
  put: async (key, { blob, ...rest }) => {
    const row: Row = { ...rest, bytes: await blob.arrayBuffer() };
    await withStore('readwrite', (s) => s.put(row, key));
  },
  delete: async (key) => {
    await withStore('readwrite', (s) => s.delete(key));
  },
});
