import {
  MAX_RECORDING_BYTES,
  type RecordingBeginRequest,
  type RecordingBeginResponse,
  type RecordingConfirmResponse,
  type RecordingLink,
  type RecordingStatus,
} from '../../contracts';
import { probeAudio } from '../../core/audio';
import { can, type Permission, participationsGranting } from '../../core/authz';
import type { RequestContext } from '../../core/context';
import { ForbiddenError } from '../../core/errors';
import {
  readAll,
  retryStorage,
  type StorageProvider,
  StorageUnavailableError,
  storageKey,
} from '../../core/storage';
import { counter } from '../../core/telemetry';
import { newId } from '../../core/uuid';
import type { Database } from '../../db/client';
import { type AccessSpec, assertAccess } from '../courses';
import {
  AttemptOverError,
  NotASpeakingQuestionError,
  RecordingContentError,
  RecordingKeyReusedError,
  RecordingMissingError,
  RecordingNotFoundError,
  RecordingRateError,
  RecordingStorageError,
  RecordingTooLongError,
  TooManyRecordingsError,
} from './recordings.errors';
import type { Own, RecordingsRepository } from './recordings.repository';

// The recorded answers of speaking questions. A recording is personal data: the bytes are in object storage only, every URL is
// short-lived, every fetch is audited (by the database function that hands out the key), and nothing here logs a URL or a key.

const UPLOAD_URL_SECONDS = 300;
const LISTEN_URL_SECONDS = 120;
/** a recorder stops a moment after the limit it was told */
const DURATION_TOLERANCE_MS = 2000;
const SWEEP_BATCH = 200;
const MAX_SWEEP_BATCHES = 20;

const EXTENSION: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
};

export function createRecordingsService(deps: {
  db: Database;
  recordingsRepo: RecordingsRepository;
  storage: StorageProvider;
  config: { graceSeconds: number };
  now?: () => Date;
}) {
  const { db, recordingsRepo: repo, storage, config } = deps;
  const now = deps.now ?? (() => new Date());

  const own = (ctx: RequestContext, offeringId: string): Own => {
    if (!ctx.tenantId) throw new ForbiddenError();
    return { tenantId: ctx.tenantId, userId: ctx.userId, offeringId };
  };

  /** Nothing found: someone outside the offering hears what every offering route says; a participant, "no such recording". */
  async function missing(
    ctx: RequestContext,
    offeringId: string,
    permission: Permission,
  ): Promise<never> {
    const o = own(ctx, offeringId);
    const a: AccessSpec = {
      ...o,
      viewAll: can(ctx, 'course.read'),
      accountAllowed: can(ctx, permission),
      allowedBy: participationsGranting(permission),
    };
    const acc = await db.withTenant(o.tenantId, (tx) => repo.offeringAccess(tx, a));
    assertAccess(acc);
    throw new RecordingNotFoundError();
  }

  async function stored<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await retryStorage(fn);
    } catch (err) {
      if (err instanceof StorageUnavailableError) throw new RecordingStorageError();
      throw err;
    }
  }

  const uploads = (result: string) =>
    counter('lms_recording_uploads_total', 'Recorded answers by the outcome of their check').add(
      1,
      {
        result,
      },
    );

  return {
    async begin(
      ctx: RequestContext,
      offeringId: string,
      attemptId: string,
      body: RecordingBeginRequest,
    ): Promise<RecordingBeginResponse> {
      const o = own(ctx, offeringId);
      const r = await db.withoutTenant((conn) =>
        repo.begin(conn, {
          ...o,
          attemptId,
          position: body.position,
          requestKey: body.requestKey,
          id: newId(),
          contentType: body.contentType,
          size: body.size,
          grace: config.graceSeconds,
          now: now(),
        }),
      );
      switch (r.result) {
        case 'ok':
          break;
        case 'submitted':
        case 'closed':
          throw new AttemptOverError();
        case 'not_speaking':
          throw new NotASpeakingQuestionError();
        case 'key_reused':
          throw new RecordingKeyReusedError();
        case 'too_many':
          throw new TooManyRecordingsError();
        case 'rate_limited':
          throw new RecordingRateError();
        default:
          return missing(ctx, offeringId, 'submission.create');
      }
      const recordingId = r.id as string;
      const status = r.status as 'pending' | 'ready';
      const target =
        status === 'ready'
          ? null
          : await stored(async () =>
              storage.createUploadTarget({
                key: storageKey(o.tenantId, recordingId),
                contentType: body.contentType,
                maxBytes: body.size,
                ttlSeconds: UPLOAD_URL_SECONDS,
              }),
            );
      return {
        recordingId,
        status,
        upload: target ? { ...target, expiresAt: target.expiresAt.toISOString() } : null,
        maxSeconds: Number(r.maxSeconds),
      };
    },

    /**
     * The browser says it finished. The bytes are read with NO transaction open; the declared type is never trusted: it must be
     * what the bytes are. A refused upload is marked (the sweeper removes the object) and removed at once as well.
     */
    async confirm(
      ctx: RequestContext,
      offeringId: string,
      attemptId: string,
      recordingId: string,
    ): Promise<RecordingConfirmResponse> {
      const o = own(ctx, offeringId);
      const p = { ...o, attemptId, recordingId };
      const e = await db.withoutTenant((conn) => repo.expected(conn, p));
      if (e.result !== 'ok') return missing(ctx, offeringId, 'submission.create');
      const done = (durationMs: number): RecordingConfirmResponse => ({
        recordingId,
        status: 'ready',
        durationSeconds: Math.round(durationMs / 100) / 10,
      });
      if (e.status === 'ready') return done(Number(e.durationMs));
      const key = e.key as string;
      const object = await stored(() => storage.inspect(key));
      if (!object) throw new RecordingMissingError();
      const maxSeconds = Number(e.maxSeconds);
      const fits = object.size === Number(e.size) && object.size <= MAX_RECORDING_BYTES;
      const bytes = fits ? await stored(() => readAll(storage, key, MAX_RECORDING_BYTES)) : null;
      const info = bytes ? probeAudio(bytes) : null;
      const matches = info !== null && info.mime === e.contentType;
      const tooLong = matches && info.durationMs > maxSeconds * 1000 + DURATION_TOLERANCE_MS;
      const accepted = matches && !tooLong;
      const r = await db.withoutTenant((conn) =>
        repo.finish(conn, {
          ...p,
          accepted,
          durationMs: info ? Math.round(info.durationMs) : null,
          sha256: accepted ? object.sha256 : null,
          // judged by when the confirm ARRIVED, not by how long reading the bytes took
          now: ctx.arrival ? new Date(ctx.arrival.atMs) : now(),
        }),
      );
      if (r.result === 'submitted') throw new AttemptOverError();
      if (r.result !== 'ok') return missing(ctx, offeringId, 'submission.create');
      uploads(accepted ? 'accepted' : tooLong ? 'too_long' : 'not_audio');
      if (!accepted) {
        await stored(() => storage.remove([key]));
        if (tooLong) throw new RecordingTooLongError(maxSeconds);
        throw new RecordingContentError();
      }
      return done(Number(r.durationMs));
    },

    /** One definer call: who may hear it, the audit row, the key. Then the URL. */
    async link(
      ctx: RequestContext,
      offeringId: string,
      recordingId: string,
    ): Promise<RecordingLink> {
      const o = own(ctx, offeringId);
      const r = await db.withoutTenant((conn) =>
        repo.access(conn, { ...o, recordingId, reviewAll: can(ctx, 'recording.review') }),
      );
      if (r.result !== 'ok') return missing(ctx, offeringId, 'content.view');
      const contentType = r.contentType as string;
      const target = await stored(async () =>
        storage.createDownloadTarget({
          key: r.key as string,
          // a neutral name: never the learner's
          fileName: `recording.${EXTENSION[contentType] ?? 'bin'}`,
          contentType,
          inline: true,
          ttlSeconds: LISTEN_URL_SECONDS,
        }),
      );
      counter('lms_recording_fetches_total', 'Links handed out to hear a recording').add(1, {
        as: r.as as string,
      });
      return { url: target.url, expiresAt: target.expiresAt.toISOString() };
    },

    /**
     * The worker: marks abandoned uploads, deletes the objects of everything marked, then records that they are gone. A crash in
     * between is harmless: the next round deletes again (a missing object is not an error).
     */
    /** Counts for the privacy screens: whoever decides erasures may see what is held. */
    async status(ctx: RequestContext): Promise<RecordingStatus> {
      const tenantId = ctx.tenantId;
      if (!tenantId || !can(ctx, 'privacy.erasure.approve')) throw new ForbiddenError();
      const c = await db.withTenant(tenantId, (tx) => repo.status(tx, tenantId));
      const n = (k: string) => Number(c[k] ?? 0);
      return {
        kept: n('kept'),
        waitingForUpload: n('waitingForUpload'),
        waitingForRemoval: n('waitingForRemoval'),
        removed: { erased: n('erased'), rejected: n('rejected'), abandoned: n('abandoned') },
      };
    },

    async sweep(signal?: AbortSignal): Promise<number> {
      let total = 0;
      for (let i = 0; i < MAX_SWEEP_BATCHES && !signal?.aborted; i++) {
        const at = now();
        const due = await db.withoutTenant((conn) => repo.sweep(conn, at, SWEEP_BATCH));
        if (due.length === 0) break;
        await retryStorage(() => storage.remove(due.map((d) => d.key)));
        total += await db.withoutTenant((conn) =>
          repo.removed(
            conn,
            due.map((d) => d.id),
            at,
          ),
        );
        if (due.length < SWEEP_BATCH) break;
      }
      if (total > 0) counter('lms_recording_removed_total', 'Recording objects deleted').add(total);
      return total;
    },
  };
}
export type RecordingsService = ReturnType<typeof createRecordingsService>;
