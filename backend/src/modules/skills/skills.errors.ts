import { BadRequestError, ConflictError, type ErrorDetail, NotFoundError } from '../../core/errors';

export class SkillNotFoundError extends NotFoundError {
  constructor() {
    super('skill_not_found', 'This skill does not exist');
  }
}
export class SkillKeyTakenError extends ConflictError {
  constructor() {
    super('skill_key_taken', 'Another skill of this college has this key');
  }
}
export class SkillTargetNotFoundError extends NotFoundError {
  constructor() {
    super(
      'skill_target_not_found',
      'The question, assessment or rubric criterion does not exist in this college',
    );
  }
}
export class InvalidSkillTagsError extends BadRequestError {
  constructor(details: ErrorDetail[]) {
    super('invalid_skill_tags', 'The skill tags are not valid', details);
  }
}
