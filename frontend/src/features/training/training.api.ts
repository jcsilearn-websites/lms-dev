import type {
  BadgeDto,
  BatchLearnerPage,
  BatchPageDto,
  BatchTrainerList,
  CertificateDto,
  CertificatePageDto,
  CohortAnalytics,
  ProgramDetail,
  ProgramPageDto,
  RecordingStatus,
  RewardSettings,
  SkillPageDto,
  SkillTagsDto,
  TrainingBatchDto,
  UnlockRuleList,
} from '@lms/backend/contracts';
import { api } from '../../shared/api/client';

// The administrator's training screens. Types only from the backend.

export const keys = {
  programs: ['training', 'programs'] as const,
  program: (id: string) => ['training', 'program', id] as const,
  batches: (programId: string) => ['training', 'batches', programId] as const,
  batch: (id: string) => ['training', 'batch', id] as const,
  learners: (id: string) => ['training', 'learners', id] as const,
  trainers: (id: string) => ['training', 'trainers', id] as const,
  skills: ['training', 'skills'] as const,
  tags: (questionId: string) => ['training', 'tags', questionId] as const,
  badges: ['training', 'badges'] as const,
  xp: ['training', 'xp'] as const,
  certificates: (status: string) => ['training', 'certificates', status] as const,
  analytics: (programId: string) => ['training', 'analytics', programId] as const,
  recordings: ['training', 'recordings'] as const,
  rules: (offeringId: string) => ['training', 'rules', offeringId] as const,
};

const P = (id: string) => `/training-programs/${id}`;
const B = (id: string) => `/training-batches/${id}`;
const get = <T>(path: string, signal?: AbortSignal, query?: Record<string, string | number>) =>
  api<T>(path, { signal, ...(query ? { query } : {}) });
const post = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', ...(body === undefined ? {} : { body }) });
const patch = <T = unknown>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
const put = <T = unknown>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });
const page = (after: string | undefined, limit = 25) => ({ limit, ...(after ? { after } : {}) });

export const programs = (after: string | undefined, signal?: AbortSignal) =>
  get<ProgramPageDto>('/training-programs', signal, page(after));
export const program = (id: string, signal?: AbortSignal) => get<ProgramDetail>(P(id), signal);
export const createProgram = (body: { requestKey: string; code: string; title: string }) =>
  post<ProgramDetail>('/training-programs', body);
export const patchProgram = (id: string, body: Record<string, unknown>) =>
  patch<ProgramDetail>(P(id), body);
export const setProgramSkills = (
  id: string,
  skills: {
    skillId: string;
    levels: { name: string; minPercent: number }[];
    minPercent: number | null;
  }[],
) => put(`${P(id)}/skills`, { skills });
export const addStage = (id: string, title: string) => post(`${P(id)}/stages`, { title });
export const renameStage = (id: string, stageId: string, title: string) =>
  patch(`${P(id)}/stages/${stageId}`, { title });
export const deleteProgram = (id: string) => del(P(id));
export const reorderStages = (id: string, stageIds: string[]) =>
  post(`${P(id)}/stages/reorder`, { stageIds });
export const deleteStage = (id: string, stageId: string) => del(`${P(id)}/stages/${stageId}`);
export const setStageMilestone = (id: string, stageId: string, milestoneItemId: string | null) =>
  patch(`${P(id)}/stages/${stageId}`, { milestoneItemId });
export const setStageOfferings = (id: string, stageId: string, offeringIds: string[]) =>
  put(`${P(id)}/stages/${stageId}/offerings`, { offeringIds });

export const batches = (programId: string, after: string | undefined, signal?: AbortSignal) =>
  get<BatchPageDto>(`${P(programId)}/batches`, signal, page(after));
export const createBatch = (
  programId: string,
  body: { requestKey: string; name: string; startDate: string },
) => post<TrainingBatchDto>(`${P(programId)}/batches`, body);
export const batch = (id: string, signal?: AbortSignal) => get<TrainingBatchDto>(B(id), signal);
export const patchBatch = (id: string, body: Record<string, unknown>) =>
  patch<TrainingBatchDto>(B(id), body);
export const learners = (id: string, after: string | undefined, signal?: AbortSignal) =>
  get<BatchLearnerPage>(`${B(id)}/learners`, signal, page(after, 50));
export const enrol = (id: string, membershipIds: string[]) =>
  post(`${B(id)}/learners`, { membershipIds });
export const removeLearner = (id: string, membershipId: string) =>
  del(`${B(id)}/learners/${membershipId}`);
export const trainers = (id: string, signal?: AbortSignal) =>
  get<BatchTrainerList>(`${B(id)}/trainers`, signal);
export const addTrainer = (
  id: string,
  membershipId: string,
  participation: 'instructor' | 'assistant',
) => post(`${B(id)}/trainers`, { membershipId, participation });
export const removeTrainer = (id: string, membershipId: string) =>
  del(`${B(id)}/trainers/${membershipId}`);

export const skills = (after: string | undefined, signal?: AbortSignal) =>
  get<SkillPageDto>('/skills', signal, { ...page(after, 100), includeArchived: 'true' });
export const addDefaultSkills = () => post('/skills/defaults', {});
export const createSkill = (body: { key: string; name: string; description?: string }) =>
  post('/skills', body);
export const patchSkill = (id: string, body: Record<string, unknown>) =>
  patch(`/skills/${id}`, body);
export const questionTags = (questionId: string, signal?: AbortSignal) =>
  get<SkillTagsDto>('/skill-tags', signal, { targetKind: 'question', targetId: questionId });
export const setQuestionTags = (questionId: string, tags: { skillId: string; weight: number }[]) =>
  put('/skill-tags', { targetKind: 'question', targetId: questionId, tags });

export const badges = (signal?: AbortSignal) => get<{ items: BadgeDto[] }>('/badges', signal);
export const createBadge = (body: Record<string, unknown>) => post('/badges', body);
export const patchBadge = (id: string, body: Record<string, unknown>) =>
  patch(`/badges/${id}`, body);
export const xpRules = (signal?: AbortSignal) => get<RewardSettings>('/rewards/settings', signal);
export const patchXpRules = (body: Partial<RewardSettings>) =>
  patch<RewardSettings>('/rewards/settings', body);

export const certificates = (status: string, after: string | undefined, signal?: AbortSignal) =>
  get<CertificatePageDto>('/certificates', signal, {
    ...page(after),
    ...(status ? { status } : {}),
  });
export const revokeCertificate = (id: string, reason: string) =>
  post<CertificateDto>(`/certificates/${id}/revoke`, { reason });
/** The same approval as the first time: the rules are checked again; one request key makes at most one certificate. */
export const issueCertificate = (programId: string, membershipId: string, requestKey: string) =>
  post<CertificateDto>(`${P(programId)}/learners/${membershipId}/certificate`, { requestKey });
export const certificateDownload = (id: string) =>
  get<{ url: string }>(`/certificates/${id}/download`);
export const programAnalytics = (programId: string, signal?: AbortSignal) =>
  get<CohortAnalytics>(`${P(programId)}/analytics`, signal);
export const recordingStatus = (signal?: AbortSignal) =>
  get<RecordingStatus>('/recordings/status', signal);

export const unlockRules = (offeringId: string, signal?: AbortSignal) =>
  get<UnlockRuleList>(`/offerings/${offeringId}/unlock-rules`, signal);
export const addUnlockRule = (offeringId: string, body: Record<string, unknown>) =>
  post(`/offerings/${offeringId}/unlock-rules`, body);
export const removeUnlockRule = (offeringId: string, ruleId: string) =>
  del(`/offerings/${offeringId}/unlock-rules/${ruleId}`);
