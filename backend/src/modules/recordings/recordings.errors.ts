import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
} from '../../core/errors';

export class RecordingNotFoundError extends NotFoundError {
  constructor() {
    super('recording_not_found', 'This recording does not exist');
  }
}
export class NotASpeakingQuestionError extends BadRequestError {
  constructor() {
    super('not_a_speaking_question', 'This question does not take a recording');
  }
}
export class RecordingKeyReusedError extends ConflictError {
  constructor() {
    super('request_key_reused', 'This request key was already used for another recording');
  }
}
export class AttemptOverError extends ConflictError {
  constructor() {
    super('attempt_closed', 'This attempt is over: no more recordings');
  }
}
export class TooManyRecordingsError extends ConflictError {
  constructor() {
    super('too_many_recordings', 'This question already has as many recordings as allowed');
  }
}
export class RecordingRateError extends TooManyRequestsError {
  constructor() {
    super('rate_limited', 'Too many recordings in the last hour: try again later');
  }
}
export class RecordingMissingError extends ConflictError {
  constructor() {
    super('upload_missing', 'Nothing was uploaded for this recording yet');
  }
}
export class RecordingContentError extends BadRequestError {
  constructor() {
    super('recording_content_mismatch', 'The upload is not audio of the declared type and size');
  }
}
export class RecordingTooLongError extends BadRequestError {
  constructor(seconds: number) {
    super('audio_too_long', `A recording may be at most ${seconds} seconds long`);
  }
}
export class RecordingStorageError extends ServiceUnavailableError {
  constructor() {
    super('storage_unavailable', 'File storage is not available right now: try again shortly');
  }
}
