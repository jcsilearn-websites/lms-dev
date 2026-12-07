import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { member } from '../../../../test/unit-ctx';
import { wav } from '../../../../test/wav';
import { type StorageProvider, StorageUnavailableError } from '../../../core/storage';
import type { Database } from '../../../db/client';
import type { RecordingsRepository } from '../recordings.repository';
import { createRecordingsService } from '../recordings.service';

const db = {
  withoutTenant: async <T>(fn: (c: never) => Promise<T>) => fn(undefined as never),
  withTenant: async <T>(_t: string, fn: (c: never) => Promise<T>) => fn(undefined as never),
} as unknown as Database;

const AUDIO = wav(2);
const expected = {
  result: 'ok',
  key: 'tenant/rec',
  contentType: 'audio/wav',
  size: AUDIO.length,
  status: 'pending',
  attemptStatus: 'in_progress',
  maxSeconds: 10,
};

function build(over: {
  repo?: Partial<Record<keyof RecordingsRepository, unknown>>;
  storage?: Partial<Record<keyof StorageProvider, unknown>>;
}) {
  const repo = {
    begin: vi.fn(),
    expected: vi.fn(async () => expected),
    finish: vi.fn(async (_c, p) => ({ result: 'ok', durationMs: p.durationMs })),
    access: vi.fn(),
    offeringAccess: vi.fn(),
    sweep: vi.fn(async () => []),
    removed: vi.fn(async (_c, ids: string[]) => ids.length),
    ...over.repo,
  };
  const storage = {
    inspect: vi.fn(async () => ({ size: AUDIO.length, head: AUDIO, sha256: 'a'.repeat(64) })),
    read: vi.fn(async () => ({ stream: Readable.from([AUDIO]), size: AUDIO.length })),
    remove: vi.fn(async () => {}),
    createUploadTarget: vi.fn(),
    createDownloadTarget: vi.fn(async () => ({ url: '/u', expiresAt: new Date(0) })),
    ...over.storage,
  };
  const service = createRecordingsService({
    db,
    recordingsRepo: repo as unknown as RecordingsRepository,
    storage: storage as unknown as StorageProvider,
    config: { graceSeconds: 30 },
  });
  return { service, repo, storage };
}
const ctx = member();
const body = {
  position: 1,
  requestKey: 'k',
  contentType: 'audio/wav' as const,
  size: AUDIO.length,
};

describe('recordings service', () => {
  it.each([
    ['submitted', 'attempt_closed'],
    ['closed', 'attempt_closed'],
    ['not_speaking', 'not_a_speaking_question'],
    ['key_reused', 'request_key_reused'],
    ['too_many', 'too_many_recordings'],
    ['rate_limited', 'rate_limited'],
  ])('answers the verdict %s with %s and signs nothing', async (result, code) => {
    const { service, storage } = build({ repo: { begin: vi.fn(async () => ({ result })) } });
    await expect(service.begin(ctx, 'o', 'a', body)).rejects.toMatchObject({ code });
    expect(storage.createUploadTarget).not.toHaveBeenCalled();
  });

  it('records a good upload with what the bytes say', async () => {
    const { service, repo } = build({});
    await expect(service.confirm(ctx, 'o', 'a', 'r')).resolves.toMatchObject({
      durationSeconds: 2,
    });
    expect(repo.finish).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ accepted: true, durationMs: 2000, sha256: 'a'.repeat(64) }),
    );
  });

  it('refuses and deletes bytes that are not the declared audio', async () => {
    const junk = Buffer.alloc(AUDIO.length, 7);
    const { service, repo, storage } = build({
      storage: {
        read: vi.fn(async () => ({ stream: Readable.from([junk]), size: junk.length })),
      },
    });
    await expect(service.confirm(ctx, 'o', 'a', 'r')).rejects.toMatchObject({
      code: 'recording_content_mismatch',
    });
    expect(repo.finish).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ accepted: false, sha256: null }),
    );
    expect(storage.remove).toHaveBeenCalledWith(['tenant/rec']);
  });

  it('tries an unwell storage a bounded number of times, then answers 503', async () => {
    const inspect = vi.fn(async () => {
      throw new StorageUnavailableError('down');
    });
    const { service, repo } = build({ storage: { inspect } });
    await expect(service.confirm(ctx, 'o', 'a', 'r')).rejects.toMatchObject({
      code: 'storage_unavailable',
    });
    expect(inspect).toHaveBeenCalledTimes(3);
    expect(repo.finish).not.toHaveBeenCalled();
  });

  it('records objects as removed only after the storage deleted them', async () => {
    const sweep = vi.fn(async () => [{ id: 'r1', key: 'k1' }]);
    const ok = build({ repo: { sweep } });
    await expect(ok.service.sweep()).resolves.toBe(1);
    const down = build({
      repo: { sweep },
      storage: {
        remove: vi.fn(async () => {
          throw new StorageUnavailableError('down');
        }),
      },
    });
    await expect(down.service.sweep()).rejects.toThrow('down');
    expect(down.repo.removed).not.toHaveBeenCalled();
  });
});
