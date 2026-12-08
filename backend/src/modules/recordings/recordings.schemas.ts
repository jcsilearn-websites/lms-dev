import { Type } from '@sinclair/typebox';
import {
  COMMON_ERRORS,
  RecordingBeginRequestSchema,
  RecordingBeginResponseSchema,
  RecordingConfirmResponseSchema,
  RecordingLinkSchema,
  RecordingStatusSchema,
} from '../../contracts';

const tags = ['recordings'];
const Id = Type.String({ format: 'uuid' });

export const AttemptParams = Type.Object({ id: Id, attemptId: Id });
export const RecordingOfAttemptParams = Type.Object({ id: Id, attemptId: Id, recordingId: Id });
export const RecordingParams = Type.Object({ id: Id, recordingId: Id });

export const beginRouteSchema = {
  tags,
  summary: 'A short-lived upload URL for the recorded answer of a speaking question',
  params: AttemptParams,
  body: RecordingBeginRequestSchema,
  response: { 200: RecordingBeginResponseSchema, ...COMMON_ERRORS },
};
export const confirmRouteSchema = {
  tags,
  summary: 'The upload finished: the server checks the bytes (type, size, length)',
  params: RecordingOfAttemptParams,
  response: { 200: RecordingConfirmResponseSchema, ...COMMON_ERRORS },
};
export const linkRouteSchema = {
  tags,
  summary:
    'A short-lived URL to hear a recording (the learner, the staff of the offering, an administrator); audited',
  params: RecordingParams,
  response: { 200: RecordingLinkSchema, ...COMMON_ERRORS },
};
export const statusRouteSchema = {
  tags,
  summary: 'How many spoken answers the college holds, and what happened to the removed ones',
  response: { 200: RecordingStatusSchema, ...COMMON_ERRORS },
};
