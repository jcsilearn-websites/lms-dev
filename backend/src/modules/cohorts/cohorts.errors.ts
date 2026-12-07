import { NotFoundError } from '../../core/errors';

export class CohortProgramNotFoundError extends NotFoundError {
  constructor() {
    super('program_not_found', 'This training program does not exist');
  }
}
export class CohortBatchNotFoundError extends NotFoundError {
  constructor() {
    super('batch_not_found', 'This batch does not exist');
  }
}
