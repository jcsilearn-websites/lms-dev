import {
  CertificateApproveInputSchema,
  CertificateDownloadSchema,
  CertificateListQuerySchema,
  CertificatePageSchema,
  CertificateParamsSchema,
  CertificatePdfQueuedSchema,
  CertificateRevokeInputSchema,
  CertificateSchema,
  CertificateVerifyParamsSchema,
  CertificateVerifySchema,
  COMMON_ERRORS,
  PlatformCertificateApprovedSchema,
  PlatformCertificatePageSchema,
  ProgramLearnerParamsSchema,
  TrainingPageQuerySchema,
} from '../../contracts';

const tags = ['certificates'];
export const approveSchema = {
  tags,
  summary:
    'Approve and issue a certificate (step-up; idempotent per request key; needs the completion rules met)',
  params: ProgramLearnerParamsSchema,
  body: CertificateApproveInputSchema,
  response: { 200: CertificateSchema, 201: CertificateSchema, ...COMMON_ERRORS },
};
export const listSchema = {
  tags,
  summary: "The college's certificates (keyset, newest first)",
  querystring: CertificateListQuerySchema,
  response: { 200: CertificatePageSchema, ...COMMON_ERRORS },
};
export const getSchema = {
  tags,
  summary: 'One certificate',
  params: CertificateParamsSchema,
  response: { 200: CertificateSchema, ...COMMON_ERRORS },
};
export const revokeSchema = {
  tags,
  summary: 'Revoke a certificate with a reason (step-up; the record is kept)',
  params: CertificateParamsSchema,
  body: CertificateRevokeInputSchema,
  response: { 200: CertificateSchema, ...COMMON_ERRORS },
};
export const pdfSchema = {
  tags,
  summary: 'Make the PDF of a certificate again (a job)',
  params: CertificateParamsSchema,
  response: { 202: CertificatePdfQueuedSchema, ...COMMON_ERRORS },
};
export const downloadSchema = {
  tags,
  summary: 'A short-lived signed link to the PDF (audited)',
  params: CertificateParamsSchema,
  response: { 200: CertificateDownloadSchema, ...COMMON_ERRORS },
};
export const mineSchema = {
  tags,
  summary: "The caller's own certificates",
  querystring: TrainingPageQuerySchema,
  response: { 200: CertificatePageSchema, ...COMMON_ERRORS },
};
export const verifySchema = {
  tags,
  summary:
    'Check one certificate by its number (public; the same answer for a mistyped and an unknown number)',
  params: CertificateVerifyParamsSchema,
  response: { 200: CertificateVerifySchema, ...COMMON_ERRORS },
};
export const platformPendingSchema = {
  tags,
  summary: "Certificates waiting for the platform administrator's second approval",
  querystring: TrainingPageQuerySchema,
  response: { 200: PlatformCertificatePageSchema, ...COMMON_ERRORS },
};
export const platformApproveSchema = {
  tags,
  summary: 'Give the second approval of a certificate (step-up)',
  params: CertificateParamsSchema,
  response: { 200: PlatformCertificateApprovedSchema, ...COMMON_ERRORS },
};
