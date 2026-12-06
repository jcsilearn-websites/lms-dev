import { BadRequestError, ConflictError, type ErrorDetail, NotFoundError } from '../../core/errors';

export class UnlockRuleNotFoundError extends NotFoundError {
  constructor() {
    super('unlock_rule_not_found', 'This unlock rule does not exist in this offering');
  }
}
export class UnlockOverrideNotFoundError extends NotFoundError {
  constructor() {
    super('unlock_override_not_found', 'This override does not exist in this offering');
  }
}
export class InvalidUnlockRuleError extends BadRequestError {
  constructor(details: ErrorDetail[]) {
    super('invalid_unlock_rule', 'The unlock rule is not valid', details);
  }
}
export class UnlockCycleError extends ConflictError {
  constructor() {
    super('unlock_cycle', 'This rule would make content wait for itself');
  }
}
