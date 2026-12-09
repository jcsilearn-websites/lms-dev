import type {
  AilabSettings,
  AilabStatus,
  AskResult,
  Corpus,
  CorpusDetail,
  EvaluateResult,
  Leaderboard,
  RagParams,
  SampleResult,
  UpdateAilabSettings,
} from '@lms/backend/contracts';
import { api, upload } from '../../shared/api/client';

// AI Skills Lab (step 16, part 1). Types only from the backend contracts.

export const ailabKeys = {
  status: ['ailab', 'status'] as const,
  corpora: ['ailab', 'corpora'] as const,
  corpus: (id: string) => ['ailab', 'corpus', id] as const,
  leaderboard: (id: string) => ['ailab', 'leaderboard', id] as const,
  manageList: ['ailab', 'manage', 'corpora'] as const,
  manage: (id: string) => ['ailab', 'manage', 'corpus', id] as const,
  settings: ['ailab', 'settings'] as const,
};

export const getStatus = (signal?: AbortSignal) => api<AilabStatus>('/ailab/status', { signal });
export const listCorpora = (signal?: AbortSignal) =>
  api<{ items: Corpus[] }>('/ailab/rag/corpora', { signal });
export const getCorpus = (id: string, signal?: AbortSignal) =>
  api<Corpus>(`/ailab/rag/corpora/${id}`, { signal });
export const getLeaderboard = (id: string, signal?: AbortSignal) =>
  api<Leaderboard>(`/ailab/rag/corpora/${id}/leaderboard`, { signal });
export const evaluateCorpus = (id: string, params: RagParams) =>
  api<EvaluateResult>(`/ailab/rag/corpora/${id}/evaluate`, { method: 'POST', body: params });
export const askCorpus = (id: string, question: string, params: RagParams) =>
  api<AskResult>(`/ailab/rag/corpora/${id}/ask`, {
    method: 'POST',
    body: { question, ...params },
  });
export const sample = (body: { prompt: string; temperature: number; runs: number }) =>
  api<SampleResult>('/ailab/llm/sample', { method: 'POST', body });

// staff
export const getSettings = (signal?: AbortSignal) =>
  api<AilabSettings>('/ailab/settings', { signal });
export const updateSettings = (body: UpdateAilabSettings) =>
  api<AilabSettings>('/ailab/settings', { method: 'PATCH', body });
export const manageCorpora = (signal?: AbortSignal) =>
  api<{ items: Corpus[] }>('/ailab/manage/corpora', { signal });
export const manageCorpus = (id: string, signal?: AbortSignal) =>
  api<CorpusDetail>(`/ailab/manage/corpora/${id}`, { signal });
export const createCorpus = (title: string, description: string) =>
  api<Corpus>('/ailab/manage/corpora', { method: 'POST', body: { title, description } });
export const patchCorpus = (
  id: string,
  body: { title?: string; description?: string; status?: 'active' | 'archived' },
) => api<Corpus>(`/ailab/manage/corpora/${id}`, { method: 'PATCH', body });
export const addDocument = (id: string, title: string, body: string) =>
  api<{ id: string }>(`/ailab/manage/corpora/${id}/documents`, {
    method: 'POST',
    body: { title, body },
  });
export const uploadDocument = (id: string, file: File) => {
  const form = new FormData();
  form.append('file', file);
  return upload<{ id: string }>(`/ailab/manage/corpora/${id}/documents/upload`, form, () => {});
};
export const patchDocument = (docId: string, body: { title?: string; body?: string }) =>
  api<{ id: string }>(`/ailab/manage/documents/${docId}`, { method: 'PATCH', body });
export const deleteDocument = (docId: string) =>
  api<void>(`/ailab/manage/documents/${docId}`, { method: 'DELETE' });
export const addGold = (
  id: string,
  body: { question: string; expectedSnippet: string; visible: boolean },
) => api<{ id: string }>(`/ailab/manage/corpora/${id}/gold`, { method: 'POST', body });
export const patchGold = (goldId: string, body: { visible?: boolean }) =>
  api<{ id: string }>(`/ailab/manage/gold/${goldId}`, { method: 'PATCH', body });
export const deleteGold = (goldId: string) =>
  api<void>(`/ailab/manage/gold/${goldId}`, { method: 'DELETE' });
