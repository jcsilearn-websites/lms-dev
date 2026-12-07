import { ConflictError, NotFoundError } from '../../core/errors';

export class BadgeNotFoundError extends NotFoundError {
  constructor() {
    super('badge_not_found', 'This badge does not exist');
  }
}
export class BadgeKeyTakenError extends ConflictError {
  constructor() {
    super('badge_key_taken', 'Another badge of this college has this key');
  }
}
export class BoardNotFoundError extends NotFoundError {
  constructor() {
    super('leaderboard_not_found', 'This leaderboard does not exist');
  }
}
export class NotAMemberError extends NotFoundError {
  constructor() {
    super('member_not_found', 'You are not a member of this college');
  }
}
