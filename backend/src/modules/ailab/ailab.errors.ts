import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';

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
