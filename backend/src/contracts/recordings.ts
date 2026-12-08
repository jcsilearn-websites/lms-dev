import { type Static, Type } from '@sinclair/typebox';

// The recorded answers of speaking questions (step 15 B). The bytes go straight to storage; the API hands out short-lived URLs.

const Id = Type.String({ format: 'uuid' });
const DateTime = Type.String({ format: 'date-time' });

export const RECORDING_TYPES = [
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
] as const;
export const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

export const RecordingBeginRequestSchema = Type.Object(
  {
    position: Type.Integer({ minimum: 1, maximum: 500 }),
    /** one per intended recording: a repeat is answered with the same recording */
    requestKey: Id,
    contentType: Type.Union(RECORDING_TYPES.map((t) => Type.Literal(t))),
    size: Type.Integer({ minimum: 1, maximum: MAX_RECORDING_BYTES }),
  },
  { additionalProperties: false },
);
export type RecordingBeginRequest = Static<typeof RecordingBeginRequestSchema>;

export const RecordingBeginResponseSchema = Type.Object({
  recordingId: Id,
  status: Type.Union([Type.Literal('pending'), Type.Literal('ready')]),
  /** null when the recording is already stored */
  upload: Type.Union([
    Type.Null(),
    Type.Object({
      url: Type.String(),
      method: Type.Literal('PUT'),
      headers: Type.Record(Type.String(), Type.String()),
      expiresAt: DateTime,
    }),
  ]),
  maxSeconds: Type.Integer(),
});
export type RecordingBeginResponse = Static<typeof RecordingBeginResponseSchema>;

export const RecordingConfirmResponseSchema = Type.Object({
  recordingId: Id,
  status: Type.Literal('ready'),
  durationSeconds: Type.Number(),
});
export type RecordingConfirmResponse = Static<typeof RecordingConfirmResponseSchema>;

export const RecordingLinkSchema = Type.Object({ url: Type.String(), expiresAt: DateTime });
export type RecordingLink = Static<typeof RecordingLinkSchema>;

/** What the college holds of spoken answers: counts only, nobody's name and no file. */
export const RecordingStatusSchema = Type.Object({
  /** stored and playable */
  kept: Type.Integer(),
  /** upload begun, not confirmed (given up on after a day) */
  waitingForUpload: Type.Integer(),
  /** marked for deletion, the file not yet removed */
  waitingForRemoval: Type.Integer(),
  /** files removed, by why */
  removed: Type.Object({
    erased: Type.Integer(),
    rejected: Type.Integer(),
    abandoned: Type.Integer(),
  }),
});
export type RecordingStatus = Static<typeof RecordingStatusSchema>;
