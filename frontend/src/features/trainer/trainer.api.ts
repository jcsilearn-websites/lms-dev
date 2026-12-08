import type {
  BulkErrorsDto,
  BulkImportDto,
  CohortAnalytics,
  GradeRequest,
  ReviewQueue,
  ReviewQueueQuery,
  ScriptDto,
  TeachingOptions,
} from '@lms/backend/contracts';
import { api, download } from '../../shared/api/client';

// The trainer's screens: the marking queue, one attempt, a batch's numbers and the large question import. Types only from the backend.

export const trainerKeys = {
  options: ['trainer', 'options'] as const,
  queue: (f: ReviewQueueQuery) =>
    ['trainer', 'queue', f.state ?? 'pending', f.batchId ?? '', f.itemId ?? ''] as const,
  queues: ['trainer', 'queue'] as const,
  script: (offeringId: string, attemptId: string) =>
    ['trainer', 'script', offeringId, attemptId] as const,
  batch: (batchId: string) => ['trainer', 'batch', batchId] as const,
  bulk: (courseId: string, importId: string) => ['trainer', 'bulk', courseId, importId] as const,
  bulkErrors: (courseId: string, importId: string) =>
    ['trainer', 'bulk-errors', courseId, importId] as const,
};

export const teachingOptions = (signal?: AbortSignal) =>
  api<TeachingOptions>('/me/teaching-options', { signal });
export const reviewQueue = (f: ReviewQueueQuery, after: string | undefined, signal?: AbortSignal) =>
  api<ReviewQueue>('/me/grading-queue', {
    signal,
    query: { state: f.state, batchId: f.batchId, itemId: f.itemId, after, limit: 30 },
  });
export const script = (offeringId: string, attemptId: string, signal?: AbortSignal) =>
  api<ScriptDto>(`/offerings/${offeringId}/attempts/${attemptId}/grading`, { signal });
export const gradeWith = (
  offeringId: string,
  attemptId: string,
  position: number,
  body: GradeRequest,
) =>
  api<{ attemptStatus: 'submitted' | 'graded'; pendingManual: number; score: number }>(
    `/offerings/${offeringId}/attempts/${attemptId}/questions/${position}/grade`,
    { method: 'PUT', body },
  );
export const batchAnalytics = (batchId: string, signal?: AbortSignal) =>
  api<CohortAnalytics>(`/training-batches/${batchId}/analytics`, { signal });

// ---- the large import: one request key per chosen file, then the import is followed by its id
const B = (courseId: string) => `/courses/${courseId}/question-bulk-imports`;
export const bulkTemplate = (courseId: string, format: 'csv' | 'xlsx') =>
  download(`${B(courseId)}/template.${format}`, `questions-template.${format}`);
export const bulkUpload = (courseId: string, file: File, requestKey: string) => {
  const form = new FormData();
  form.append('file', file);
  return api<BulkImportDto>(B(courseId), { method: 'POST', body: form, query: { requestKey } });
};
export const bulkGet = (courseId: string, importId: string, signal?: AbortSignal) =>
  api<BulkImportDto>(`${B(courseId)}/${importId}`, { signal });
export const bulkErrors = (
  courseId: string,
  importId: string,
  after: number | undefined,
  signal?: AbortSignal,
) =>
  api<BulkErrorsDto>(`${B(courseId)}/${importId}/errors`, {
    signal,
    query: { after, limit: 100 },
  });
export const bulkErrorsFile = (courseId: string, importId: string) =>
  download(`${B(courseId)}/${importId}/errors.csv`, 'import-problems.csv');
export const bulkDecide = (courseId: string, importId: string, what: 'confirm' | 'cancel') =>
  api<BulkImportDto>(`${B(courseId)}/${importId}/${what}`, { method: 'POST' });
