// The storage abstraction: the application never touches a bucket or a directory directly. Uploads and
// downloads go through short-lived signed URLs (the browser talks to the storage, not through the API's
// business code), exactly how Google Cloud Storage signed URLs work; the local driver imitates that with
// HMAC-signed URLs served by this API (development only).

import type { Readable } from 'node:stream';

export interface UploadTarget {
  /** Where the browser PUTs the bytes. */
  url: string;
  method: 'PUT';
  /** Headers the upload must carry (besides the ones the browser sets itself). */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface DownloadTarget {
  url: string;
  expiresAt: Date;
}

/** What the confirm step learns about an uploaded object by reading it. */
export interface StoredObject {
  size: number;
  /** The first bytes (up to 8 KB) for the magic-number check. */
  head: Buffer;
  sha256: string;
}

export interface StorageProvider {
  readonly driver: 'local' | 'gcs';
  /** A signed URL to upload ONE object under `key`, at most `maxBytes`, with exactly this content type. */
  createUploadTarget(input: {
    key: string;
    contentType: string;
    maxBytes: number;
    /** a shorter life than the driver's own (never a longer one) */
    ttlSeconds?: number;
  }): UploadTarget | Promise<UploadTarget>;
  /** A signed URL that downloads the object with the given name and disposition. */
  createDownloadTarget(input: {
    key: string;
    fileName: string;
    contentType: string;
    inline: boolean;
    ttlSeconds?: number;
  }): DownloadTarget | Promise<DownloadTarget>;
  /** Reads the object (size, head, sha256); null when nothing was uploaded under the key. */
  inspect(key: string): Promise<StoredObject | null>;
  /** The object's bytes as a stream with its size (bulk exports read many objects one after another); null when missing. */
  read(key: string): Promise<{ stream: Readable; size: number } | null>;
  /** Stores a stream under `key` (replacing any object), never more than `maxBytes`; returns the bytes written. The server-built archives use it. */
  put(key: string, body: Readable, maxBytes: number): Promise<number>;
  /** Deletes objects; a missing object is not an error. */
  remove(keys: readonly string[]): Promise<void>;
}

export class StorageUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

/** The whole object in memory, for the few checks that need all of it (audio); null when missing or longer than `maxBytes`. */
export async function readAll(
  storage: Pick<StorageProvider, 'read'>,
  key: string,
  maxBytes: number,
): Promise<Buffer | null> {
  const object = await storage.read(key);
  if (!object) return null;
  if (object.size > maxBytes) {
    object.stream.destroy();
    return null;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of object.stream) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * A bounded retry for a storage call that may simply be repeated (reading, inspecting, deleting): only for "the storage is unwell",
 * `delaysMs.length` more times, with jitter. Every call keeps its own deadline (guardStorage).
 */
export async function retryStorage<T>(
  fn: () => Promise<T>,
  delaysMs: readonly number[] = [100, 400],
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const delay = delaysMs[i];
      if (delay === undefined || !(err instanceof StorageUnavailableError)) throw err;
      await new Promise((r) => setTimeout(r, delay * (0.5 + Math.random())));
    }
  }
}

/** The key of a file's bytes: `<tenant id>/<file id>`. Built from two UUIDs only, never from user text. */
export function storageKey(tenantId: string, fileId: string): string {
  return `${tenantId}/${fileId}`;
}
