import type {
  DataAnswerKey,
  DataAttemptList,
  DataAttemptResponse,
  DataChallengeDetail,
  DataChallengeList,
  DataLeaderboard,
  DataManagedChallenge,
  DataManagedList,
  ProjectCheck,
  ProjectCheckList,
} from '@lms/backend/contracts';
import { api, downloadFile, upload } from '../../shared/api/client';

// AI Skills Lab, part 3: data challenges and the project check. Types only from the backend contracts.

export const dataKeys = {
  list: ['ailab', 'data', 'list'] as const,
  challenge: (id: string) => ['ailab', 'data', 'challenge', id] as const,
  attempts: (id: string) => ['ailab', 'data', 'attempts', id] as const,
  board: (id: string) => ['ailab', 'data', 'board', id] as const,
  checks: ['ailab', 'data', 'checks'] as const,
  manageList: ['ailab', 'data', 'manage'] as const,
};

/** The limits the server states; `data.test.tsx` pins them equal to DATA_LIMITS. */
export const PROJECT_MAX_BYTES = 5 * 1024 * 1024;

export const listChallenges = (signal?: AbortSignal) =>
  api<DataChallengeList>('/ailab/data/challenges', { signal });
export const getChallenge = (id: string, signal?: AbortSignal) =>
  api<DataChallengeDetail>(`/ailab/data/challenges/${id}`, { signal });
export const getAttempts = (id: string, signal?: AbortSignal) =>
  api<DataAttemptList>(`/ailab/data/challenges/${id}/attempts`, { signal });
export const getBoard = (id: string, signal?: AbortSignal) =>
  api<DataLeaderboard>(`/ailab/data/challenges/${id}/leaderboard`, { signal });
export const submitAttempt = (
  id: string,
  body: { answers: Record<string, string>; requestKey: string },
) => api<DataAttemptResponse>(`/ailab/data/challenges/${id}/attempts`, { method: 'POST', body });

/** The browser's own download of one of the member's files (the bytes are generated for them, never stored). */
export const downloadDataFile = (id: string, name: string) =>
  downloadFile(`/ailab/data/challenges/${id}/files/${name}`, name);
export const downloadDataZip = (id: string, fileName: string) =>
  downloadFile(`/ailab/data/challenges/${id}/files.zip`, fileName);

export const getChecks = (signal?: AbortSignal) =>
  api<ProjectCheckList>('/ailab/data/project-checks', { signal });
export const checkProject = (file: File, onProgress: (fraction: number) => void) => {
  const form = new FormData();
  form.append('file', file);
  return upload<ProjectCheck>('/ailab/data/project-check', form, onProgress);
};

// staff
export const managedList = (signal?: AbortSignal) =>
  api<DataManagedList>('/ailab/manage/data/challenges', { signal });
export const installChallenge = (key: string) =>
  api<DataManagedChallenge>('/ailab/manage/data/challenges', { method: 'POST', body: { key } });
export const patchChallenge = (
  id: string,
  body: {
    title?: string;
    brief?: string;
    attemptsCap?: number;
    status?: 'draft' | 'published' | 'archived';
  },
) => api<DataManagedChallenge>(`/ailab/manage/data/challenges/${id}`, { method: 'PATCH', body });
export const getAnswerKey = (id: string, memberId: string) =>
  api<DataAnswerKey>(`/ailab/manage/data/challenges/${id}/members/${memberId}/answer-key`);
