import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
} from '../../core/errors';

export class AilabDisabledError extends ForbiddenError {
  constructor() {
    super('ailab_disabled', 'The AI Skills Lab is not switched on for your college');
  }
}
export class NotAMemberError extends NotFoundError {
  constructor() {
    super('member_not_found', 'You are not a member of this college');
  }
}
export class CorpusNotFoundError extends NotFoundError {
  constructor() {
    super('corpus_not_found', 'This document collection does not exist');
  }
}
export class DocumentNotFoundError extends NotFoundError {
  constructor() {
    super('document_not_found', 'This document does not exist');
  }
}
export class GoldNotFoundError extends NotFoundError {
  constructor() {
    super('gold_question_not_found', 'This question does not exist');
  }
}
export class CorpusFullError extends ConflictError {
  constructor() {
    super('corpus_full', 'A collection holds at most 100 documents');
  }
}
export class CorpusNotReadyError extends ConflictError {
  constructor(why: 'no_documents' | 'no_questions') {
    super(
      'corpus_not_ready',
      why === 'no_documents'
        ? 'This collection has no documents yet'
        : 'This collection has no test questions yet',
    );
  }
}
export class CorpusArchivedError extends ConflictError {
  constructor() {
    super('corpus_archived', 'This collection is archived');
  }
}
export class AilabProviderNotReadyError extends ConflictError {
  constructor() {
    super(
      'ailab_provider_not_ready',
      'The AI Skills Lab needs a real model provider before it can be switched on in production',
    );
  }
}
export class UploadFileError extends BadRequestError {
  constructor(code: string, message: string) {
    super(code, message);
  }
}
export class GoldFullError extends ConflictError {
  constructor() {
    super('gold_full', 'A collection holds at most 100 test questions');
  }
}

// ---------------------------------------------------------------- Prompt Arena (part 2)
export class PromptChallengeNotFoundError extends NotFoundError {
  constructor() {
    super('prompt_challenge_not_found', 'This challenge does not exist');
  }
}
export class PromptRunNotFoundError extends NotFoundError {
  constructor() {
    super('prompt_run_not_found', 'This run does not exist');
  }
}
export class PromptCaseNotFoundError extends NotFoundError {
  constructor() {
    super('prompt_case_not_found', 'This test case does not exist');
  }
}
export class PromptTooLongError extends BadRequestError {
  constructor(max: number) {
    super('prompt_too_long', `Your prompt can have at most ${max} characters for this challenge`);
  }
}
export class PromptEmptyError extends BadRequestError {
  constructor() {
    super('prompt_empty', 'Write a prompt first');
  }
}
export class RunActiveError extends ConflictError {
  constructor() {
    super('run_active', 'One of your runs is still being checked. Wait for it to finish.');
  }
}
export class RunCooldownError extends TooManyRequestsError {
  constructor(readonly seconds: number) {
    super(
      'run_cooldown',
      `Wait ${seconds} more second${seconds === 1 ? '' : 's'} before running this challenge again`,
    );
  }
}
export class RequestKeyReusedError extends ConflictError {
  constructor() {
    super('request_key_reused', 'This request key was already used for a different prompt');
  }
}
export class ChallengeNotReadyError extends ConflictError {
  constructor(why: string) {
    super('challenge_not_ready', why);
  }
}
export class ChallengeLockedError extends ConflictError {
  constructor() {
    super(
      'challenge_has_runs',
      'Learners have already run this challenge, so its cases and grading rules cannot change. Archive it and make a new one.',
    );
  }
}
export class CasesFullError extends ConflictError {
  constructor() {
    super('cases_full', 'A challenge holds at most 12 test cases');
  }
}
export class InvalidPromptSpecError extends BadRequestError {
  constructor(code: string, message: string) {
    super(code, message);
  }
}

// step 16 part 3: data challenges and the project inspector
export class DataChallengeNotFoundError extends NotFoundError {
  constructor() {
    super('data_challenge_not_found', 'This challenge does not exist');
  }
}
export class DataChallengeExistsError extends ConflictError {
  constructor() {
    super('data_challenge_exists', 'This college already has this challenge');
  }
}
export class DefinitionNotFoundError extends NotFoundError {
  constructor() {
    super('definition_not_found', 'There is no such challenge to install');
  }
}
export class AttemptsExhaustedError extends ConflictError {
  constructor() {
    super('attempts_exhausted', 'You have used all your attempts for this challenge');
  }
}
export class DataAnswersInvalidError extends BadRequestError {
  constructor(why: string) {
    super('answers_invalid', why);
  }
}
export class DataFileNotFoundError extends NotFoundError {
  constructor() {
    super('data_file_not_found', 'This file does not exist');
  }
}
export class MemberNotFoundError extends NotFoundError {
  constructor() {
    super('member_not_found', 'This member does not exist in your college');
  }
}
export class UploadTooLargeError extends AppError {
  constructor(message = 'The file is too large') {
    super(413, 'file_too_large', message);
  }
}

// step 16 part 4: the Security Lab
export class SecurityRulesRequiredError extends ForbiddenError {
  constructor() {
    super(
      'security_rules_required',
      'Read and accept the rules of engagement before you use the Security Lab',
    );
  }
}
export class SecurityRulesVersionError extends BadRequestError {
  constructor() {
    super(
      'rules_version_stale',
      'The rules of engagement changed. Reload the page and read them again.',
    );
  }
}
export class SecurityChallengeNotFoundError extends NotFoundError {
  constructor() {
    super('security_challenge_not_found', 'This challenge does not exist');
  }
}
export class SecurityChallengeExistsError extends ConflictError {
  constructor() {
    super('security_challenge_exists', 'This college already has this challenge');
  }
}
export class PuzzleNotFoundError extends NotFoundError {
  constructor() {
    super('puzzle_not_found', 'This puzzle does not exist');
  }
}
