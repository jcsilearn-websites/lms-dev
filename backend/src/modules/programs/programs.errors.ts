import { BadRequestError, ConflictError, type ErrorDetail, NotFoundError } from '../../core/errors';

export class ProgramNotFoundError extends NotFoundError {
  constructor() {
    super('program_not_found', 'This training program does not exist');
  }
}
export class StageNotFoundError extends NotFoundError {
  constructor() {
    super('stage_not_found', 'This stage does not exist in this program');
  }
}
export class BatchNotFoundError extends NotFoundError {
  constructor() {
    super('batch_not_found', 'This batch does not exist');
  }
}
export class BatchLearnerNotFoundError extends NotFoundError {
  constructor() {
    super('batch_learner_not_found', 'This person is not an active learner of this batch');
  }
}
export class ProgramCodeTakenError extends ConflictError {
  constructor() {
    super('program_code_taken', 'Another training program of this college has this code');
  }
}
export class BatchNameTakenError extends ConflictError {
  constructor() {
    super('batch_name_taken', 'Another batch of this program has this name');
  }
}
export class RequestKeyReusedError extends ConflictError {
  constructor() {
    super('request_key_reused', 'This request key was used for another request');
  }
}
export class BatchClosedError extends ConflictError {
  constructor() {
    super('batch_closed', 'This batch is closed');
  }
}
export class ProgramHasBatchesError extends ConflictError {
  constructor() {
    super('program_has_batches', 'A stage cannot be removed from a program that has batches');
  }
}
export class ProgramHasLearnersError extends ConflictError {
  constructor(learners: number) {
    super(
      'program_has_learners',
      `This program cannot be deleted while learners are enrolled (${learners} now). Remove them from its batches first.`,
    );
  }
}
export class InvalidProgramError extends BadRequestError {
  constructor(details: ErrorDetail[]) {
    super('invalid_program', 'The program is not valid', details);
  }
}
export class LearnerNotEnrolledError extends NotFoundError {
  constructor() {
    super(
      'learner_not_enrolled',
      'This person is not an active learner of a batch of this program',
    );
  }
}
export class LearnerNotActiveError extends ConflictError {
  constructor() {
    super('learner_not_active', 'This member is removed or suspended and cannot be evaluated');
  }
}
export class EvaluationNotFoundError extends NotFoundError {
  constructor() {
    super('evaluation_not_found', 'This learner has not been evaluated yet');
  }
}
