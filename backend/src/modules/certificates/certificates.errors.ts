import {
  AppError,
  ConflictError,
  type ErrorDetail,
  ForbiddenError,
  NotFoundError,
} from '../../core/errors';

export class CertificateNotFoundError extends NotFoundError {
  constructor() {
    super('certificate_not_found', 'This certificate does not exist');
  }
}
export class NotEligibleError extends AppError {
  constructor(details: ErrorDetail[]) {
    super(
      409,
      'not_eligible',
      'This learner does not meet the completion rules of the program yet',
      details,
    );
  }
}
export class CertificateRequestKeyReusedError extends ConflictError {
  constructor() {
    super('request_key_reused', 'This request key was already used for another certificate');
  }
}
export class CertificateLearnerNotActiveError extends ConflictError {
  constructor() {
    super('learner_not_active', 'This member is not an active member and cannot be certified');
  }
}
export class CertificateLearnerNotEnrolledError extends NotFoundError {
  constructor() {
    super(
      'learner_not_enrolled',
      'This person is not an active learner of a batch of this program',
    );
  }
}
export class CertificateBusyError extends ConflictError {
  constructor() {
    super(
      'certificate_changed',
      "The learner's results changed while the certificate was being issued; try again",
    );
  }
}
export class CertificateRevokedError extends ConflictError {
  constructor() {
    super('certificate_revoked', 'This certificate has been revoked');
  }
}
export class CertificateNotIssuedError extends ConflictError {
  constructor() {
    super('certificate_not_issued', 'This certificate is waiting for its second approval');
  }
}
export class PdfNotReadyError extends ConflictError {
  constructor(erased: boolean) {
    super(
      'pdf_not_ready',
      erased
        ? 'The PDF of this certificate was deleted'
        : 'The PDF of this certificate is not ready yet',
    );
  }
}
export class CertificateForbiddenError extends ForbiddenError {}
