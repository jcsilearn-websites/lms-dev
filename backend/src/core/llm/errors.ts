import { TooManyRequestsError } from '../errors';

export class AilabBudgetExceededError extends TooManyRequestsError {
  constructor(readonly scope: 'member' | 'college' = 'member') {
    super(
      'ailab_budget_exceeded',
      scope === 'member'
        ? 'You have used all your AI calls for today. They come back tomorrow.'
        : "Your college has used all of today's AI calls. They come back tomorrow.",
    );
  }
}
