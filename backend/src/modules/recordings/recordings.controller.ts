import type { Static } from '@sinclair/typebox';
import type { FastifyRequest } from 'fastify';
import type { RecordingBeginRequest } from '../../contracts';
import { contextFrom } from '../../core/context';
import type {
  AttemptParams,
  RecordingOfAttemptParams,
  RecordingParams,
} from './recordings.schemas';
import type { RecordingsService } from './recordings.service';

export function createRecordingsController(deps: { recordingsService: RecordingsService }) {
  const { recordingsService: svc } = deps;
  return {
    begin: (
      request: FastifyRequest<{
        Params: Static<typeof AttemptParams>;
        Body: RecordingBeginRequest;
      }>,
    ) => svc.begin(contextFrom(request), request.params.id, request.params.attemptId, request.body),
    confirm: (request: FastifyRequest<{ Params: Static<typeof RecordingOfAttemptParams> }>) =>
      svc.confirm(
        contextFrom(request),
        request.params.id,
        request.params.attemptId,
        request.params.recordingId,
      ),
    status: (request: FastifyRequest) => svc.status(contextFrom(request)),
    link: (request: FastifyRequest<{ Params: Static<typeof RecordingParams> }>) =>
      svc.link(contextFrom(request), request.params.id, request.params.recordingId),
  };
}
export type RecordingsController = ReturnType<typeof createRecordingsController>;
